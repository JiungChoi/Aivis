using System.Net;
using System.Text;
using System.Text.Json;

namespace AIVIS.API.Tests;

/// <summary>D4 end-to-end: /api/services/:name/avail and /api/ops/** through the real router to a fake agentd.</summary>
public class OpsProxyHttpTests
{
    private static async Task<JsonElement> Json(HttpResponseMessage res) =>
        JsonDocument.Parse(await res.Content.ReadAsStringAsync()).RootElement;

    private static StringContent JsonBody(string json) => new(json, Encoding.UTF8, "application/json");

    [Fact]
    public async Task Ops_require_session_401()
    {
        await using var agent = await FakeAgentd.StartAsync();
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);

        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.GetAsync("/api/ops/events")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.GetAsync("/api/ops/notify/outbox")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.PostAsync("/api/ops/notify/ack", JsonBody("{\"ids\":[\"n-1\"]}"))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await api.Client.GetAsync("/api/services/tutor/avail?range=7d")).StatusCode);
        Assert.Empty(agent.Requests);
    }

    [Fact]
    public async Task Avail_events_outbox_pass_through()
    {
        await using var agent = await FakeAgentd.StartAsync();
        agent.Responses["GET /v1/services/tutor/avail"] = (200, "{\"range\":\"7d\",\"ratio\":0.99,\"points\":[]}");
        agent.Responses["GET /v1/events"] = (200, "{\"items\":[{\"service\":\"tutor\",\"from\":\"up\",\"to\":\"down\"}],\"limit\":20}");
        agent.Responses["GET /v1/notify/outbox"] = (503, "{\"error\":\"notify_disabled\"}");
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);
        await api.LoginAsync();

        var avail = await api.Client.GetAsync("/api/services/tutor/avail?range=7d");
        Assert.Equal(HttpStatusCode.OK, avail.StatusCode);
        Assert.Equal("{\"range\":\"7d\",\"ratio\":0.99,\"points\":[]}", await avail.Content.ReadAsStringAsync());
        Assert.Contains(agent.Requests, r => r.PathAndQuery == "/v1/services/tutor/avail?range=7d");

        var events = await api.Client.GetAsync("/api/ops/events?limit=20&service=tutor");
        Assert.Equal(HttpStatusCode.OK, events.StatusCode);
        Assert.Equal("down", (await Json(events)).GetProperty("items")[0].GetProperty("to").GetString());
        Assert.Contains(agent.Requests, r => r.PathAndQuery == "/v1/events?limit=20&service=tutor");

        // agentd errors pass through verbatim.
        var outbox = await api.Client.GetAsync("/api/ops/notify/outbox");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, outbox.StatusCode);
        Assert.Equal("{\"error\":\"notify_disabled\"}", await outbox.Content.ReadAsStringAsync());
        Assert.All(agent.Requests, r => Assert.Equal("Bearer test-token-0123456789", r.Authorization));
    }

    [Fact]
    public async Task Ack_forwards_only_validated_ids()
    {
        await using var agent = await FakeAgentd.StartAsync();
        agent.Responses["POST /v1/notify/ack"] = (200, "{\"acked\":1,\"remaining\":0}");
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);
        await api.LoginAsync();

        var ok = await api.Client.PostAsync("/api/ops/notify/ack", JsonBody("{\"ids\":[\"n-abc\"],\"drop\":\"me\"}"));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        Assert.Equal(1, (await Json(ok)).GetProperty("acked").GetInt32());
        var seen = Assert.Single(agent.Requests);
        Assert.Equal("POST", seen.Method);
        Assert.Equal("{\"ids\":[\"n-abc\"]}", seen.Body);

        var bad = await api.Client.PostAsync("/api/ops/notify/ack", JsonBody("{\"ids\":[]}"));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        Assert.Equal("bad_ids", (await Json(bad)).GetProperty("reason").GetString());
        Assert.Single(agent.Requests);
    }

    [Fact]
    public async Task Ops_disallowed_and_oversized_never_reach_agentd()
    {
        await using var agent = await FakeAgentd.StartAsync();
        await using var api = await ApiHost.StartAsync(agent.BaseUrl);
        await api.LoginAsync();

        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.GetAsync("/api/ops/reload")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await api.Client.GetAsync("/api/ops/notify/ack")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await api.Client.GetAsync("/api/services/tutor/avail?range=1y")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await api.Client.GetAsync("/api/ops/events?limit=-1")).StatusCode);

        var huge = "{\"ids\":[\"" + new string('a', 70_000) + "\"]}";
        Assert.Equal((HttpStatusCode)413, (await api.Client.PostAsync("/api/ops/notify/ack", JsonBody(huge))).StatusCode);
        Assert.Empty(agent.Requests);
    }
}
