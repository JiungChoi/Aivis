using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using AIVIS.API.Extensions;
using AIVIS.API.Routers;
using AIVIS.Infrastructure.Extensions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace AIVIS.API.Tests;

/// <summary>Fake agentd on a random loopback port. Records every request it receives.</summary>
public sealed class FakeAgentd : IAsyncDisposable
{
    public sealed record Seen(string Method, string PathAndQuery, string? Authorization, string Body);

    private readonly WebApplication _app;
    public ConcurrentQueue<Seen> Requests { get; } = new();
    public string BaseUrl { get; }

    /// <summary>Override response per "METHOD path" key; default 200 {"ok":true,"path":...}.</summary>
    public ConcurrentDictionary<string, (int Status, string Json)> Responses { get; } = new();

    private FakeAgentd(WebApplication app, string baseUrl) { _app = app; BaseUrl = baseUrl; }

    public static async Task<FakeAgentd> StartAsync()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var app = builder.Build();
        FakeAgentd? self = null;
        app.Run(async ctx =>
        {
            var body = await new StreamReader(ctx.Request.Body).ReadToEndAsync();
            var pq = ctx.Request.Path + ctx.Request.QueryString;
            self!.Requests.Enqueue(new Seen(ctx.Request.Method, pq, ctx.Request.Headers.Authorization.ToString(), body));
            var (status, json) = self.Responses.TryGetValue($"{ctx.Request.Method} {ctx.Request.Path}", out var r)
                ? r
                : (200, $"{{\"ok\":true,\"path\":\"{ctx.Request.Path}\"}}");
            ctx.Response.StatusCode = status;
            ctx.Response.ContentType = "application/json; charset=utf-8";
            await ctx.Response.WriteAsync(json);
        });
        await app.StartAsync();
        self = new FakeAgentd(app, app.Urls.First());
        return self;
    }

    public async ValueTask DisposeAsync() => await _app.DisposeAsync();
}

/// <summary>Minimal AIVIS host with only the auth + services routes (no DB).</summary>
public sealed class ApiHost : IAsyncDisposable
{
    private readonly WebApplication _app;
    public HttpClient Client { get; }
    public CookieContainer Cookies { get; } = new();
    public string BaseUrl { get; }

    private ApiHost(WebApplication app, string baseUrl)
    {
        _app = app;
        BaseUrl = baseUrl;
        Client = new HttpClient(new HttpClientHandler { CookieContainer = Cookies, UseCookies = true })
        {
            BaseAddress = new Uri(baseUrl),
        };
    }

    public static async Task<ApiHost> StartAsync(string? agentBaseUrl, string? agentToken = "test-token-0123456789", string? password = "pw-1234")
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.Logging.ClearProviders();
        builder.WebHost.UseUrls("http://127.0.0.1:0");
        var settings = new Dictionary<string, string?>
        {
            ["Agent:BaseUrl"] = agentBaseUrl ?? "http://127.0.0.1:1",
            ["Agent:Token"] = agentToken,
            ["APP_PASSWORD"] = password,
        };
        builder.Configuration.AddInMemoryCollection(settings);
        builder.Services.AddMemoryCache();
        builder.Services.AddAgentClient(builder.Configuration);
        builder.Services.AddSessionAuth();
        var app = builder.Build();
        app.MapAuthRoutes();
        app.MapServicesRoutes();
        await app.StartAsync();
        return new ApiHost(app, app.Urls.First());
    }

    public Task<HttpResponseMessage> LoginAsync(string password = "pw-1234") =>
        Client.PostAsJsonAsync("/api/auth/login", new { password });

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        await _app.DisposeAsync();
    }
}
