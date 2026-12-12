using AIVIS.API.Routers;

namespace AIVIS.API.Tests;

/// <summary>D4: avail range + /api/ops/** (events, notify outbox/ack) allow-list.</summary>
public class OpsProxyRulesTests
{
    [Theory]
    [InlineData(null, "/v1/services/tutor/avail?range=24h")]
    [InlineData("", "/v1/services/tutor/avail?range=24h")]
    [InlineData("24h", "/v1/services/tutor/avail?range=24h")]
    [InlineData("7d", "/v1/services/tutor/avail?range=7d")]
    public void Avail_maps_range(string? range, string expected)
    {
        var r = ServicesProxyRules.Resolve("GET", "tutor/avail", range: range);
        Assert.Null(r.Error);
        Assert.Equal(expected, r.Target!.AgentPath);
        Assert.False(r.Target.IsList);
    }

    [Theory]
    [InlineData("30d")]
    [InlineData("24H")]
    [InlineData("24h&x=1")]
    public void Avail_bad_range_rejected(string range) =>
        Assert.Equal("bad_range", ServicesProxyRules.Resolve("GET", "tutor/avail", range: range).Error!.Reason);

    [Fact]
    public void Avail_is_get_only() =>
        Assert.Equal(404, ServicesProxyRules.Resolve("POST", "tutor/avail").Error!.Status);

    [Theory]
    [InlineData("GET", "events", null, null, "/v1/events")]
    [InlineData("GET", "events", "50", null, "/v1/events?limit=50")]
    [InlineData("GET", "events", "9999", null, "/v1/events?limit=500")]
    [InlineData("GET", "events", "20", "order-manager", "/v1/events?limit=20&service=order-manager")]
    [InlineData("GET", "events", null, "tutor", "/v1/events?service=tutor")]
    [InlineData("GET", "notify/outbox", null, null, "/v1/notify/outbox")]
    public void Ops_get_shapes_map_to_agentd(string method, string path, string? limit, string? service, string expected)
    {
        var r = ServicesProxyRules.ResolveOps(method, path, limit, service);
        Assert.Null(r.Error);
        Assert.Equal(expected, r.Target!.AgentPath);
        Assert.Null(r.Target.ConfirmName);
    }

    [Theory]
    [InlineData("GET", "events", "0", null, 400)]
    [InlineData("GET", "events", "abc", null, 400)]
    [InlineData("GET", "events", null, "a b", 400)]
    [InlineData("GET", "events", null, "..", 400)]
    [InlineData("POST", "events", null, null, 404)]
    [InlineData("GET", "notify/ack", null, null, 404)]
    [InlineData("POST", "notify/outbox", null, null, 404)]
    [InlineData("GET", "", null, null, 404)]
    [InlineData("GET", "notify", null, null, 404)]
    [InlineData("GET", "notify/send", null, null, 404)]
    [InlineData("DELETE", "notify/outbox", null, null, 405)]
    [InlineData("GET", "../services", null, null, 400)]
    public void Ops_everything_else_rejected(string method, string path, string? limit, string? service, int status)
    {
        var r = ServicesProxyRules.ResolveOps(method, path, limit, service);
        Assert.Null(r.Target);
        Assert.Equal(status, r.Error!.Status);
    }

    [Fact]
    public void Ack_reserializes_validated_ids()
    {
        var r = ServicesProxyRules.ResolveOps("POST", "notify/ack", body: "{\"ids\":[\"n-1\",\"n-2\"],\"extra\":true}");
        Assert.Null(r.Error);
        Assert.Equal("/v1/notify/ack", r.Target!.AgentPath);
        Assert.Equal("{\"ids\":[\"n-1\",\"n-2\"]}", r.Target.Body);
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not json")]
    [InlineData("[]")]
    [InlineData("{}")]
    [InlineData("{\"ids\":[]}")]
    [InlineData("{\"ids\":\"n-1\"}")]
    [InlineData("{\"ids\":[1]}")]
    [InlineData("{\"ids\":[\"n 1\"]}")]
    [InlineData("{\"ids\":[\"..\"]}")]
    public void Ack_bad_ids_rejected(string? body) =>
        Assert.Equal("bad_ids", ServicesProxyRules.ResolveOps("POST", "notify/ack", body: body).Error!.Reason);

    [Fact]
    public void Ack_caps_at_500_ids()
    {
        string Body(int n) => "{\"ids\":[" + string.Join(',', Enumerable.Range(0, n).Select(i => $"\"n-{i}\"")) + "]}";
        Assert.Null(ServicesProxyRules.ResolveOps("POST", "notify/ack", body: Body(500)).Error);
        Assert.Equal("bad_ids", ServicesProxyRules.ResolveOps("POST", "notify/ack", body: Body(501)).Error!.Reason);
    }
}
