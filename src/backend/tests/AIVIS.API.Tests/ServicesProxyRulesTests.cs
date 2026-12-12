using AIVIS.API.Routers;

namespace AIVIS.API.Tests;

public class ServicesProxyRulesTests
{
    [Theory]
    [InlineData("GET", "", "/v1/services")]
    [InlineData("GET", "tutor", "/v1/services/tutor")]
    [InlineData("GET", "tutor/logs/server", "/v1/services/tutor/logs/server")]
    [InlineData("POST", "tutor/start", "/v1/services/tutor/start")]
    [InlineData("POST", "tutor/stop", "/v1/services/tutor/stop")]
    [InlineData("POST", "tutor/restart", "/v1/services/tutor/restart")]
    [InlineData("POST", "order-manager/jobs/com.aivis.db-backup/run", "/v1/services/order-manager/jobs/com.aivis.db-backup/run")]
    [InlineData("POST", "tutor/tunnel/reissue", "/v1/services/tutor/tunnel/reissue")]
    [InlineData("POST", "reload", "/v1/reload")]
    public void Allowed_shapes_map_to_agentd_paths(string method, string path, string expected)
    {
        var r = ServicesProxyRules.Resolve(method, path);
        Assert.Null(r.Error);
        Assert.Equal(expected, r.Target!.AgentPath);
        Assert.Equal(method, r.Target.Method.Method);
    }

    [Theory]
    [InlineData("POST", "", 404)]                 // no POST on the list
    [InlineData("POST", "tutor", 404)]            // no POST on detail
    [InlineData("GET", "tutor/stop", 404)]        // control is POST-only
    [InlineData("POST", "tutor/kill", 404)]       // unknown action
    [InlineData("POST", "tutor/logs/server", 404)]
    [InlineData("GET", "tutor/jobs/x/run", 404)]
    [InlineData("POST", "tutor/tunnel/delete", 404)]
    [InlineData("GET", "a/b/c/d/e", 404)]
    [InlineData("DELETE", "tutor", 405)]
    [InlineData("PUT", "tutor/start", 405)]
    [InlineData("GET", "tutor/logs/..", 400)]     // dot segment
    [InlineData("GET", "..", 400)]
    [InlineData("GET", "tu tor", 400)]
    [InlineData("POST", "tutor;rm/start", 400)]
    public void Everything_else_is_rejected(string method, string path, int status)
    {
        var r = ServicesProxyRules.Resolve(method, path);
        Assert.Null(r.Target);
        Assert.Equal(status, r.Error!.Status);
    }

    [Theory]
    [InlineData("tutor/stop", "tutor")]
    [InlineData("tutor/restart", "tutor")]
    [InlineData("tutor/tunnel/reissue", "tutor")]
    [InlineData("tutor/start", null)]
    [InlineData("order-manager/jobs/com.aivis.db-backup/run", null)]
    [InlineData("reload", null)]
    public void Destructive_actions_require_confirm_name(string path, string? confirm)
    {
        var r = ServicesProxyRules.Resolve("POST", path);
        Assert.Equal(confirm, r.Target!.ConfirmName);
    }

    [Fact]
    public void Reissue_sends_agentd_confirm_body()
    {
        var r = ServicesProxyRules.Resolve("POST", "bus/tunnel/reissue");
        Assert.Equal("{\"confirm\":\"bus\"}", r.Target!.Body);
    }

    [Theory]
    [InlineData(null, "")]
    [InlineData("200", "?lines=200")]
    [InlineData("99999", "?lines=2000")]
    public void Log_lines_are_capped(string? lines, string suffix)
    {
        var r = ServicesProxyRules.Resolve("GET", "tutor/logs/server", lines);
        Assert.Equal($"/v1/services/tutor/logs/server{suffix}", r.Target!.AgentPath);
    }

    [Theory]
    [InlineData("abc")]
    [InlineData("0")]
    [InlineData("-5")]
    public void Bad_log_lines_rejected(string lines) =>
        Assert.Equal(400, ServicesProxyRules.Resolve("GET", "tutor/logs/server", lines).Error!.Status);

    [Fact]
    public void Only_list_is_cacheable() =>
        Assert.True(ServicesProxyRules.Resolve("GET", "").Target!.IsList
                    && !ServicesProxyRules.Resolve("GET", "tutor").Target!.IsList);
}
