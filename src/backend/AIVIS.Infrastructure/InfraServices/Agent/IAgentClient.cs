namespace AIVIS.Infrastructure.InfraServices.Agent;

/// <summary>Raw agentd response, passed through to the browser untouched.</summary>
public sealed record AgentResponse(int StatusCode, string ContentType, byte[] Body);

/// <summary>agentd is down / refused the connection.</summary>
public sealed class AgentUnreachableException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>agentd accepted the connection but did not answer in time.</summary>
public sealed class AgentTimeoutException(string message, Exception? inner = null) : Exception(message, inner);

public interface IAgentClient
{
    /// <summary>True when AGENT__TOKEN is configured.</summary>
    bool IsConfigured { get; }

    /// <summary>
    /// Sends one request to agentd (<paramref name="pathAndQuery"/> starts with /v1/).
    /// Throws <see cref="AgentUnreachableException"/> / <see cref="AgentTimeoutException"/>.
    /// </summary>
    Task<AgentResponse> SendAsync(HttpMethod method, string pathAndQuery, string? jsonBody, TimeSpan timeout, CancellationToken ct);
}
