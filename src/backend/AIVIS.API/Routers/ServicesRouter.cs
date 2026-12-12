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
/// D4: /api/ops/** (events, notify outbox/ack) → agentd /v1/events, /v1/notify/* — same session gate.
/// </summary>
public static partial class ServicesRouter
{
    private const string ListCacheKey = "agentd:services";
    private static readonly TimeSpan ListCacheDuration = TimeSpan.FromSeconds(10);

    public static IEndpointRouteBuilder MapServicesRoutes(this IEndpointRouteBuilder app)
    {
        static async ValueTask<object?> RequireSession(EndpointFilterInvocationContext ctx, EndpointFilterDelegate next) =>
            SessionAuth.IsAuthenticated(ctx.HttpContext)
                ? await next(ctx)
                : Results.Json(new { ok = false, reason = "unauthorized" }, statusCode: 401);

        var group = app.MapGroup("/api/services").AddEndpointFilter(RequireSession);

        string[] methods = ["GET", "POST"];
        group.MapMethods("", methods, (HttpContext ctx, IAgentClient agent, IMemoryCache cache, CancellationToken ct) =>
            ProxyAsync(ctx, "", agent, cache, ct));
        group.MapMethods("/{**path}", methods, (string? path, HttpContext ctx, IAgentClient agent, IMemoryCache cache, CancellationToken ct) =>
            ProxyAsync(ctx, path, agent, cache, ct));

        // Cross-service ops (events, notify outbox). Separate prefix: /api/services/events would read "events" as a service name.
        var ops = app.MapGroup("/api/ops").AddEndpointFilter(RequireSession);
        ops.MapMethods("/{**path}", methods, (string? path, HttpContext ctx, IAgentClient agent, IMemoryCache cache, CancellationToken ct) =>
            OpsProxyAsync(ctx, path, agent, cache, ct));

        return app;
    }

    private static Task<IResult> ProxyAsync(
        HttpContext ctx, string? path, IAgentClient agent, IMemoryCache cache, CancellationToken ct)
    {
        var q = ctx.Request.Query;
        var resolved = ServicesProxyRules.Resolve(ctx.Request.Method, path, q["lines"].ToString(), q["range"].ToString());
        return ForwardAsync(ctx, resolved, agent, cache, ct);
    }

    private static async Task<IResult> OpsProxyAsync(
        HttpContext ctx, string? path, IAgentClient agent, IMemoryCache cache, CancellationToken ct)
    {
        string? body = null;
        if (HttpMethods.IsPost(ctx.Request.Method))
        {
            if (ctx.Request.ContentLength > ServicesProxyRules.MaxOpsBodyBytes)
                return Results.Json(new { ok = false, reason = "body_too_large" }, statusCode: 413);
            using var reader = new StreamReader(ctx.Request.Body);
            var buf = new char[ServicesProxyRules.MaxOpsBodyBytes + 1];
            var n = await reader.ReadBlockAsync(buf.AsMemory(), ct);
            if (n > ServicesProxyRules.MaxOpsBodyBytes)
                return Results.Json(new { ok = false, reason = "body_too_large" }, statusCode: 413);
            body = new string(buf, 0, n);
        }
        var q = ctx.Request.Query;
        var resolved = ServicesProxyRules.ResolveOps(ctx.Request.Method, path, q["limit"].ToString(), q["service"].ToString(), body);
        return await ForwardAsync(ctx, resolved, agent, cache, ct);
    }

    private static async Task<IResult> ForwardAsync(
        HttpContext ctx, ServicesProxyRules.Resolution resolved, IAgentClient agent, IMemoryCache cache, CancellationToken ct)
    {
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
    public const int MaxEventLimit = 500;
    public const int MaxAckIds = 500;
    public const int MaxOpsBodyBytes = 64 * 1024;

    /// <summary>agentd avail ranges (24h = 5-min bins, 7d = 35-min bins).</summary>
    public static readonly IReadOnlySet<string> AvailRanges = new HashSet<string> { "24h", "7d" };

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
    /// <param name="range">Raw ?range= value for availability (24h|7d, default 24h).</param>
    public static Resolution Resolve(string method, string? path, string? lines = null, string? range = null)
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
            case 2 when isGet && parts[1] == "avail":
            {
                var r = string.IsNullOrEmpty(range) ? "24h" : range;
                if (!AvailRanges.Contains(r)) return Fail(400, "bad_range");
                return Ok(HttpMethod.Get, $"/v1/services/{Enc(parts[0])}/avail?range={r}", TimeSpan.FromSeconds(15));
            }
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

    /// <summary>/api/ops/** shapes: GET events, GET notify/outbox, POST notify/ack.</summary>
    /// <param name="path">Path after /api/ops/.</param>
    /// <param name="limit">Raw ?limit= for events (1~500, clamped).</param>
    /// <param name="service">Raw ?service= filter for events.</param>
    /// <param name="body">Request body for POST notify/ack — re-serialized after validation, never forwarded raw.</param>
    public static Resolution ResolveOps(string method, string? path, string? limit = null, string? service = null, string? body = null)
    {
        var parts = (path ?? "").Split('/', StringSplitOptions.RemoveEmptyEntries);
        if (parts.Any(p => !SegmentRegex().IsMatch(p) || p.Trim('.').Length == 0))
            return Fail(400, "bad_param");

        var isGet = HttpMethods.IsGet(method);
        var isPost = HttpMethods.IsPost(method);
        if (!isGet && !isPost) return Fail(405, "method_not_allowed");

        switch (parts)
        {
            case ["events"] when isGet:
            {
                var query = new List<string>();
                if (!string.IsNullOrEmpty(limit))
                {
                    if (!int.TryParse(limit, out var n) || n < 1) return Fail(400, "bad_param");
                    query.Add($"limit={Math.Min(n, MaxEventLimit)}");
                }
                if (!string.IsNullOrEmpty(service))
                {
                    if (!SegmentRegex().IsMatch(service) || service.Trim('.').Length == 0) return Fail(400, "bad_param");
                    query.Add($"service={Uri.EscapeDataString(service)}");
                }
                return Ok(HttpMethod.Get, "/v1/events" + (query.Count > 0 ? "?" + string.Join('&', query) : ""), TimeSpan.FromSeconds(15));
            }
            case ["notify", "outbox"] when isGet:
                return Ok(HttpMethod.Get, "/v1/notify/outbox", TimeSpan.FromSeconds(15));
            case ["notify", "ack"] when isPost:
            {
                var ids = ParseAckIds(body);
                if (ids is null) return Fail(400, "bad_ids");
                return Ok(HttpMethod.Post, "/v1/notify/ack", TimeSpan.FromSeconds(15),
                    body: JsonSerializer.Serialize(new { ids }));
            }
            default:
                return Fail(404, "not_allowed");
        }
    }

    /// <summary>{"ids":["n-..."]} with 1~500 segment-safe strings; null when malformed.</summary>
    public static string[]? ParseAckIds(string? body)
    {
        if (string.IsNullOrWhiteSpace(body)) return null;
        try
        {
            using var doc = JsonDocument.Parse(body);
            if (doc.RootElement.ValueKind != JsonValueKind.Object ||
                !doc.RootElement.TryGetProperty("ids", out var arr) || arr.ValueKind != JsonValueKind.Array)
                return null;
            var n = arr.GetArrayLength();
            if (n < 1 || n > MaxAckIds) return null;
            var ids = new string[n];
            var i = 0;
            foreach (var el in arr.EnumerateArray())
            {
                if (el.ValueKind != JsonValueKind.String) return null;
                var id = el.GetString()!;
                if (!SegmentRegex().IsMatch(id) || id.Trim('.').Length == 0) return null;
                ids[i++] = id;
            }
            return ids;
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
