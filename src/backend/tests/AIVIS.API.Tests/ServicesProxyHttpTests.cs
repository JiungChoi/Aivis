using System.Net;
using System.Net.Http.Json;
using System.Text.Json;

namespace AIVIS.API.Tests;

public class ServicesProxyHttpTests
{
    private static async Task<JsonElement> Json(HttpResponseMessage res) =>
        JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;

    private static HttpRequestMessage Post(string path, string? confirm = null)
    {
        var req = new HttpRequestMessage(HttpMethod.Post, path);
        if (confirm is not null) req.Headers.Add("X-Confirm", confirm);
        return req;
    }

    [Fact]
    public async Task Services_require_session_401()
    {
        await using var agent = await FakeAgentd.StartAsync();
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);

        foreach (var (m, p) in new[] { ("GET", "/api/services"), ("GET", "/api/services/tutor"), ("POST", "/api/services/tutor/start") })
        {
            var res = await api.Client.SendAsync(new HttpRequestMessage(new HttpMethod(m), p));
            Assert.Equal(HttpStatusCode.Unauthorized, res.StatusCode);
            Assert.Equal("unauthorized", (await Json(res)).GetProperty("reason").GetString());
        }
        Assert.Empty(agent.Requests);
    }

    [Fact]
    public async Task Login_sets_httponly_lax_cookie_and_me_reflects_it()
    {
        await using var api = await ApiHost.StartAsync(null);

        var me0 = await Json(await api.Client.GetAsync("/api/auth/me"));
        Assert.False(me0.GetProperty("authenticated").GetBoolean());
        Assert.True(me0.GetProperty("configured").GetBoolean());

        Assert.Equal(HttpStatusCode.Unauthorized, (await api.LoginAsync("wrong")).StatusCode);

        var ok = await api.LoginAsync();
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var setCookie = string.Join(";", ok.Headers.GetValues("Set-Cookie")).ToLowerInvariant();
        Assert.Contains("aivis_session=", setCookie);
        Assert.Contains("httponly", setCookie);
        Assert.Contains("samesite=lax", setCookie);
        Assert.DoesNotContain("secure", setCookie);   // plain http
        Assert.Contains("path=/api", setCookie);

        Assert.True((await Json(await api.Client.GetAsync("/api/auth/me"))).GetProperty("authenticated").GetBoolean());

        await api.Client.PostAsync("/api/auth/logout", null);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.GetAsync("/api/services")).StatusCode);
    }

    [Fact]
    public async Task Secure_cookie_behind_https_proxy()
    {
        await using var api = await ApiHost.StartAsync(null);
        var req = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = JsonContent.Create(new { password = "pw-1234" }) };
        req.Headers.Add("X-Forwarded-Proto", "https");
        var res = await api.Client.SendAsync(req);
        Assert.Contains("secure", string.Join(";", res.Headers.GetValues("Set-Cookie")).ToLowerInvariant());
    }

    [Fact]
    public async Task Login_without_password_configured_is_503()
    {
        await using var api = await ApiHost.StartAsync(null, password: null);
        var res = await api.LoginAsync("");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Equal("auth_not_configured", (await Json(res)).GetProperty("reason").GetString());
    }

    [Fact]
    public async Task Repeated_wrong_passwords_are_throttled()
    {
        await using var api = await ApiHost.StartAsync(null);
        for (var i = 0; i < 5; i++) await api.LoginAsync("nope");
        Assert.Equal((HttpStatusCode)429, (await api.LoginAsync()).StatusCode);
    }

    [Fact]
    public async Task Passthrough_with_bearer_and_list_cache()
    {
        await using var agent = await FakeAgentd.StartAsync();
        agent.Responses["GET /v1/services"] = (200, "[{\"name\":\"tutor\",\"state\":\"up\"}]");
        agent.Responses["GET /v1/services/nope"] = (400, "{\"error\":\"bad_param\"}");
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);
        await api.LoginAsync();

        var first = await api.Client.GetAsync("/api/services");
        Assert.Equal(HttpStatusCode.OK, first.StatusCode);
        Assert.Equal("[{\"name\":\"tutor\",\"state\":\"up\"}]", await first.Content.ReadAsStringAsync());
        var second = await api.Client.GetAsync("/api/services");
        Assert.Equal("hit", second.Headers.GetValues("X-Cache").Single());
        Assert.Single(agent.Requests);
        Assert.Equal("Bearer test-token-0123456789", agent.Requests.Single().Authorization);

        // Non-2xx from agentd is passed through verbatim.
        var bad = await api.Client.GetAsync("/api/services/nope");
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal("{\"error\":\"bad_param\"}", await bad.Content.ReadAsStringAsync());

        // Logs: lines capped at 2000.
        await api.Client.GetAsync("/api/services/tutor/logs/server?lines=9000");
        Assert.Contains(agent.Requests, r => r.PathAndQuery == "/v1/services/tutor/logs/server?lines=2000");

        // A control action invalidates the list cache.
        await api.Client.SendAsync(Post("/api/services/tutor/start"));
        await api.Client.GetAsync("/api/services");
        Assert.Equal(2, agent.Requests.Count(r => r.PathAndQuery == "/v1/services"));
    }

    [Fact]
    public async Task Disallowed_paths_never_reach_agentd()
    {
        await using var agent = await FakeAgentd.StartAsync();
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);
        await api.LoginAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.SendAsync(Post("/api/services/tutor/kill"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.GetAsync("/api/services/tutor/stop")).StatusCode);
        Assert.Equal(HttpStatusCode.MethodNotAllowed, (await api.Client.DeleteAsync("/api/services/tutor")).StatusCode);
        Assert.Empty(agent.Requests);
    }

    [Fact]
    public async Task Destructive_actions_need_matching_X_Confirm()
    {
        await using var agent = await FakeAgentd.StartAsync();
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);
        await api.LoginAsync();

        foreach (var path in new[] { "/api/services/tutor/stop", "/api/services/tutor/restart", "/api/services/tutor/tunnel/reissue" })
        {
            var none = await api.Client.SendAsync(Post(path));
            Assert.Equal(HttpStatusCode.Forbidden, none.StatusCode);
            Assert.Equal("confirm_required", (await Json(none)).GetProperty("reason").GetString());
            Assert.Equal(HttpStatusCode.Forbidden, (await api.Client.SendAsync(Post(path, "bus"))).StatusCode);
            Assert.Equal(HttpStatusCode.Forbidden, (await api.Client.SendAsync(Post(path, "TUTOR"))).StatusCode);
        }
        Assert.Empty(agent.Requests);

        Assert.Equal(HttpStatusCode.OK, (await api.Client.SendAsync(Post("/api/services/tutor/stop", "tutor"))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await api.Client.SendAsync(Post("/api/services/tutor/tunnel/reissue", "tutor"))).StatusCode);
        Assert.Contains(agent.Requests, r => r.PathAndQuery == "/v1/services/tutor/stop" && r.Method == "POST");
        Assert.Contains(agent.Requests, r => r.PathAndQuery == "/v1/services/tutor/tunnel/reissue" && r.Body == "{\"confirm\":\"tutor\"}");

        // start is not destructive.
        Assert.Equal(HttpStatusCode.OK, (await api.Client.SendAsync(Post("/api/services/tutor/start"))).StatusCode);
    }

    [Fact]
    public async Task Agent_down_is_503_agentd_unreachable()
    {
        await using var api = await ApiHost.StartAsync("http://127.0.0.1:1");
        await api.LoginAsync();
        var res = await api.Client.GetAsync("/api/services");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        var body = await Json(res);
        Assert.False(body.GetProperty("ok").GetBoolean());
        Assert.Equal("agentd_unreachable", body.GetProperty("reason").GetString());
    }

    [Fact]
    public async Task Missing_agent_token_is_503()
    {
        await using var agent = await FakeAgentd.StartAsync();
        await using var api = await ApiHost.StartAsync(agent.BaseUrl, agentToken: "");
        await api.LoginAsync();
        var res = await api.Client.GetAsync("/api/services");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, res.StatusCode);
        Assert.Equal("agent_token_missing", (await Json(res)).GetProperty("reason").GetString());
        Assert.Empty(agent.Requests);
    }

    /// <summary>
    /// Real agentd smoke (read-only GETs). Runs only when AIVIS_LIVE_AGENT_TOKEN is set, e.g.
    /// AIVIS_LIVE_AGENT_TOKEN=$(grep ^AGENT_TOKEN= ../Aivis-Agentd/.env | cut -d= -f2-) dotnet test
    /// </summary>
    [Fact]
    public async Task Live_agentd_list_detail_logs_when_configured()
    {
        var token = Environment.GetEnvironmentVariable("AIVIS_LIVE_AGENT_TOKEN");
        if (string.IsNullOrEmpty(token)) return;
        var baseUrl = Environment.GetEnvironmentVariable("AIVIS_LIVE_AGENT_URL") ?? "http://127.0.0.1:8150";
        await using var api = await ApiHost.StartAsync(baseUrl, agentToken: token);
        await api.LoginAsync();

        var list = await api.Client.GetAsync("/api/services");
        Assert.Equal(HttpStatusCode.OK, list.StatusCode);
        var arr = await Json(list);
        Assert.True(arr.GetArrayLength() >= 1);
        var name = arr[0].GetProperty("name").GetString()!;

        var detail = await Json(await api.Client.GetAsync($"/api/services/{name}"));
        Assert.True(detail.TryGetProperty("detail", out _));

        // Destructive call without confirm is stopped at the main backend (agentd never sees it).
        Assert.Equal(HttpStatusCode.Forbidden, (await api.Client.SendAsync(Post($"/api/services/{name}/stop"))).StatusCode);
    }
}
