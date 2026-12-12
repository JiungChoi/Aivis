using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

namespace AIVIS.API.Auth;

/// <summary>
/// Single-owner password session (APP_PASSWORD). Mirrors the PWA apps' login:
/// POST /api/auth/login sets an HttpOnly cookie; only /api/services/** requires it for now.
/// Sessions live in memory — a backend restart logs everyone out (acceptable at 1-user scale).
/// </summary>
public static class SessionAuth
{
    public const string CookieName = "aivis_session";
    public const string ConfirmHeader = "X-Confirm";
    public const string PasswordConfigKey = "APP_PASSWORD";
    public static readonly TimeSpan SessionTtl = TimeSpan.FromHours(12);

    /// <summary>Constant-time compare (hash first so length differences don't leak).</summary>
    public static bool PasswordMatches(string? input, string? expected)
    {
        if (string.IsNullOrEmpty(expected) || input is null) return false;
        var a = SHA256.HashData(Encoding.UTF8.GetBytes(input));
        var b = SHA256.HashData(Encoding.UTF8.GetBytes(expected));
        return CryptographicOperations.FixedTimeEquals(a, b);
    }

    /// <summary>Secure only over https (direct or via a TLS-terminating proxy).</summary>
    public static bool IsHttps(HttpRequest request) =>
        request.IsHttps ||
        string.Equals(request.Headers["X-Forwarded-Proto"].ToString(), "https", StringComparison.OrdinalIgnoreCase);

    public static CookieOptions CookieOptions(HttpRequest request, TimeSpan? maxAge) => new()
    {
        HttpOnly = true,
        SameSite = SameSiteMode.Lax,
        Secure = IsHttps(request),
        Path = "/api",
        MaxAge = maxAge,
        IsEssential = true,
    };

    public static bool IsAuthenticated(HttpContext ctx) =>
        ctx.Request.Cookies.TryGetValue(CookieName, out var token) &&
        ctx.RequestServices.GetRequiredService<ISessionStore>().Validate(token);
}

public interface ISessionStore
{
    string Create();
    bool Validate(string? token);
    void Revoke(string? token);
}

public sealed class InMemorySessionStore(TimeProvider clock) : ISessionStore
{
    private readonly ConcurrentDictionary<string, DateTimeOffset> _sessions = new();

    public string Create()
    {
        PurgeExpired();
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(32))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');
        _sessions[token] = clock.GetUtcNow() + SessionAuth.SessionTtl;
        return token;
    }

    public bool Validate(string? token)
    {
        if (string.IsNullOrEmpty(token) || !_sessions.TryGetValue(token, out var expires)) return false;
        if (expires > clock.GetUtcNow()) return true;
        _sessions.TryRemove(token, out _);
        return false;
    }

    public void Revoke(string? token)
    {
        if (!string.IsNullOrEmpty(token)) _sessions.TryRemove(token, out _);
    }

    private void PurgeExpired()
    {
        var now = clock.GetUtcNow();
        foreach (var (k, v) in _sessions)
            if (v <= now) _sessions.TryRemove(k, out _);
    }
}

/// <summary>Brute-force brake: 5 failed logins per client within 5 minutes → 429 until the window passes.</summary>
public sealed class LoginGuard(TimeProvider clock)
{
    public const int MaxFailures = 5;
    public static readonly TimeSpan Window = TimeSpan.FromMinutes(5);
    private readonly ConcurrentDictionary<string, List<DateTimeOffset>> _failures = new();

    public bool IsBlocked(string key)
    {
        if (!_failures.TryGetValue(key, out var list)) return false;
        lock (list)
        {
            list.RemoveAll(t => t <= clock.GetUtcNow() - Window);
            return list.Count >= MaxFailures;
        }
    }

    public void RecordFailure(string key)
    {
        var list = _failures.GetOrAdd(key, _ => []);
        lock (list) list.Add(clock.GetUtcNow());
    }

    public void Reset(string key) => _failures.TryRemove(key, out _);
}
