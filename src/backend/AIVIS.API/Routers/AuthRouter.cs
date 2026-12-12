using AIVIS.API.Auth;

namespace AIVIS.API.Routers;

public static class AuthRouter
{
    public sealed record LoginRequest(string? Password);

    public static IEndpointRouteBuilder MapAuthRoutes(this IEndpointRouteBuilder app)
    {
        // POST /api/auth/login  { password } → HttpOnly session cookie
        app.MapPost("/api/auth/login", (LoginRequest? body, HttpContext ctx, IConfiguration config,
            ISessionStore sessions, LoginGuard guard) =>
        {
            var expected = config[SessionAuth.PasswordConfigKey];
            if (string.IsNullOrEmpty(expected))
                return Results.Json(new { ok = false, reason = "auth_not_configured" }, statusCode: 503);

            var clientKey = ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";
            if (guard.IsBlocked(clientKey))
                return Results.Json(new { ok = false, reason = "too_many_attempts" }, statusCode: 429);

            if (!SessionAuth.PasswordMatches(body?.Password, expected))
            {
                guard.RecordFailure(clientKey);
                return Results.Json(new { ok = false, reason = "invalid_password" }, statusCode: 401);
            }

            guard.Reset(clientKey);
            var token = sessions.Create();
            ctx.Response.Cookies.Append(SessionAuth.CookieName, token,
                SessionAuth.CookieOptions(ctx.Request, SessionAuth.SessionTtl));
            return Results.Json(new { ok = true });
        });

        // POST /api/auth/logout
        app.MapPost("/api/auth/logout", (HttpContext ctx, ISessionStore sessions) =>
        {
            if (ctx.Request.Cookies.TryGetValue(SessionAuth.CookieName, out var token))
                sessions.Revoke(token);
            ctx.Response.Cookies.Delete(SessionAuth.CookieName, SessionAuth.CookieOptions(ctx.Request, null));
            return Results.Json(new { ok = true });
        });

        // GET /api/auth/me → { ok, authenticated, configured } (always 200 so the UI can branch)
        app.MapGet("/api/auth/me", (HttpContext ctx, IConfiguration config) => Results.Json(new
        {
            ok = true,
            authenticated = SessionAuth.IsAuthenticated(ctx),
            configured = !string.IsNullOrEmpty(config[SessionAuth.PasswordConfigKey]),
        }));

        return app;
    }
}
