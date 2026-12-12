using System.Text.Json;
using System.Text.RegularExpressions;
using AIVIS.API.Auth;
using AIVIS.Infrastructure.InfraServices.Agent;
using Microsoft.Extensions.Caching.Memory;

namespace AIVIS.API.Routers;

/// <summary>
/// Control-plane plugin: /api/services/** → Aivis-Agentd /v1/** (documents/control-plane-plan.md §3-3).
/// Session required; only allow-listed method/path shapes are forwarded; destructive actions need
/// an X-Confirm header equal to the service name. agentd responses are passed through as-is.
/// </summary>
public static partial class ServicesRouter
{
    private const string ListCacheKey = "agentd:services";
    private static readonly TimeSpan ListCacheDuration = TimeSpan.FromSeconds(10);

    public static IEndpointRouteBuilder MapServicesRoutes(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/services").AddEndpointFilter(async (ctx, next) =>
            SessionAuth.IsAuthenticated(ctx.HttpContext)
                ? await next(ctx)
                : Results.Json(new { ok = false, reason = "unauthorized" }, statusCode: 401));

        string[] methods = ["GET", "POST"];
        group.MapMethods("", methods, (HttpContext ctx, IAgentClient agent, IMemoryCache cache, CancellationToken ct) =>
            ProxyAsync(ctx, "", agent, cache, ct));
        group.MapMethods("/{**path}", methods, (string? path, HttpContext ctx, IAgentClient agent, IMemoryCache cache, CancellationToken ct) =>
            ProxyAsync(ctx, path, agent, cache, ct));

        return app;
    }

    private static async Task<IResult> ProxyAsync(
        HttpContext ctx, string? path, IAgentClient agent, IMemoryCache cache, CancellationToken ct)
    {
        var resolved = ServicesProxyRules.Resolve(ctx.Request.Method, path, ctx.Request.Query["lines"].ToString());
        if (resolved.Error is { } err)
            return Results.Json(new { ok = false, reason = err.Reason }, statusCode: err.Status);

        var target = resolved.Target!;
        if (target.ConfirmName is { } name &&
            !string.Equals(ctx.Request.Headers[SessionAuth.ConfirmHeader].ToString(), name, StringComparison.Ordinal))
            return Results.Json(new { ok = false, reason = "confirm_required", confirm = name }, statusCode: 403);

        if (!agent.IsConfigured)
            return Results.Json(new { ok = false, reason = "agent_token_missing" }, statusCode: 503);

        if (target.IsList && cache.TryGetValue<AgentResponse>(ListCacheKey, out var cached) && cached is not null)
        {
            ctx.Response.Headers["X-Cache"] = "hit";
            return new PassthroughResult(cached);
        }

        AgentResponse res;
        try
        {
            res = await agent.SendAsync(target.Method, target.AgentPath, target.Body, target.Timeout, ct);
        }
        catch (AgentUnreachableException)
        {
            return Results.Json(new { ok = false, reason = "agentd_unreachable" }, statusCode: 503);
        }
        catch (AgentTimeoutException)
        {
            return Results.Json(new { ok = false, reason = "agentd_timeout" }, statusCode: 504);
        }

        if (target.IsList && res.StatusCode == 200)
            cache.Set(ListCacheKey, res, ListCacheDuration);
        // Any control action changes state — next list must be fresh.
        if (target.Method == HttpMethod.Post)
            cache.Remove(ListCacheKey);

        return new PassthroughResult(res);
    }
}

/// <summary>Writes agentd's status, content-type and body verbatim.</summary>
internal sealed class PassthroughResult(AgentResponse res) : IResult
{
    public Task ExecuteAsync(HttpContext ctx)
    {
        ctx.Response.StatusCode = res.StatusCode;
        ctx.Response.ContentType = res.ContentType;
        ctx.Response.Headers.CacheControl = "no-store";
        return ctx.Response.Body.WriteAsync(res.Body).AsTask();
    }
}

/// <summary>Allow-list of forwardable shapes. Pure function — unit tested.</summary>
public static partial class ServicesProxyRules
{
    public sealed record ProxyTarget(
        HttpMethod Method, string AgentPath, string? ConfirmName, bool IsList, string? Body, TimeSpan Timeout);

    public sealed record ProxyError(int Status, string Reason);

    public sealed record Resolution(ProxyTarget? Target, ProxyError? Error);

    public const int MaxLogLines = 2000;

    /// <summary>Actions that need X-Confirm: &lt;name&gt; (stop, restart, tunnel reissue).</summary>
    public static readonly IReadOnlySet<string> DestructiveActions = new HashSet<string> { "stop", "restart" };

    [GeneratedRegex("^[A-Za-z0-9._-]{1,80}$")]
    private static partial Regex SegmentRegex();

    private static Resolution Ok(HttpMethod m, string path, TimeSpan timeout, string? confirm = null, bool list = false, string? body = null) =>
        new(new ProxyTarget(m, path, confirm, list, body, timeout), null);

    private static Resolution Fail(int status, string reason) => new(null, new ProxyError(status, reason));

    /// <param name="method">Incoming HTTP method.</param>
    /// <param name="path">Path after /api/services/ (may be null/empty for the list).</param>
    /// <param name="lines">Raw ?lines= value for log tail.</param>
    public static Resolution Resolve(string method, string? path, string? lines = null)
    {
        var parts = (path ?? "").Split('/', StringSplitOptions.RemoveEmptyEntries);
        // Dot-only segments ("..") would be normalized away by the URI parser → reject outright.
        if (parts.Any(p => !SegmentRegex().IsMatch(p) || p.Trim('.').Length == 0))
            return Fail(400, "bad_param");

        var isGet = HttpMethods.IsGet(method);
        var isPost = HttpMethods.IsPost(method);
        if (!isGet && !isPost) return Fail(405, "method_not_allowed");

        string Enc(string s) => Uri.EscapeDataString(s);

        switch (parts.Length)
        {
            case 0 when isGet:
                return Ok(HttpMethod.Get, "/v1/services", TimeSpan.FromSeconds(10), list: true);
            case 1 when isPost && parts[0] == "reload":
                return Ok(HttpMethod.Post, "/v1/reload", TimeSpan.FromSeconds(30));
            case 1 when isGet:
                return Ok(HttpMethod.Get, $"/v1/services/{Enc(parts[0])}", TimeSpan.FromSeconds(15));
            case 2 when isPost && parts[1] is "start" or "stop" or "restart":
            {
                var name = parts[0];
                return Ok(HttpMethod.Post, $"/v1/services/{Enc(name)}/{parts[1]}", TimeSpan.FromSeconds(60),
                    confirm: DestructiveActions.Contains(parts[1]) ? name : null);
            }
            case 3 when isPost && parts[1] == "tunnel" && parts[2] == "reissue":
            {
                // agentd requires {"confirm": name} in the body; we only send it after X-Confirm matched.
                var name = parts[0];
                return Ok(HttpMethod.Post, $"/v1/services/{Enc(name)}/tunnel/reissue", TimeSpan.FromSeconds(120),
                    confirm: name, body: JsonSerializer.Serialize(new { confirm = name }));
            }
            case 3 when isGet && parts[1] == "logs":
            {
                var query = "";
                if (!string.IsNullOrEmpty(lines))
                {
                    if (!int.TryParse(lines, out var n) || n < 1) return Fail(400, "bad_param");
                    query = $"?lines={Math.Min(n, MaxLogLines)}";
                }
                return Ok(HttpMethod.Get, $"/v1/services/{Enc(parts[0])}/logs/{Enc(parts[2])}{query}", TimeSpan.FromSeconds(15));
            }
            case 4 when isPost && parts[1] == "jobs" && parts[3] == "run":
                return Ok(HttpMethod.Post, $"/v1/services/{Enc(parts[0])}/jobs/{Enc(parts[2])}/run", TimeSpan.FromSeconds(30));
            default:
                return Fail(404, "not_allowed");
        }
    }
}
