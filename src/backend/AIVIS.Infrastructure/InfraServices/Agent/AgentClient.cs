using System.Net.Http.Headers;
using System.Text;
using AIVIS.Infrastructure.Configuration.Agent;
using Microsoft.Extensions.Options;

namespace AIVIS.Infrastructure.InfraServices.Agent;

public class AgentClient(HttpClient httpClient, IOptions<AgentConfig> options) : IAgentClient
{
    private readonly AgentConfig _config = options.Value;

    public bool IsConfigured => !string.IsNullOrWhiteSpace(_config.Token);

    public async Task<AgentResponse> SendAsync(
        HttpMethod method, string pathAndQuery, string? jsonBody, TimeSpan timeout, CancellationToken ct)
    {
        var url = $"{_config.BaseUrl.TrimEnd('/')}{pathAndQuery}";
        using var req = new HttpRequestMessage(method, url);
        req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _config.Token);
        if (jsonBody is not null)
            req.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");

        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try
        {
            using var res = await httpClient.SendAsync(req, cts.Token);
            var body = await res.Content.ReadAsByteArrayAsync(cts.Token);
            var contentType = res.Content.Headers.ContentType?.ToString() ?? "application/json; charset=utf-8";
            return new AgentResponse((int)res.StatusCode, contentType, body);
        }
        catch (HttpRequestException e)
        {
            throw new AgentUnreachableException($"agentd unreachable: {e.Message}", e);
        }
        catch (OperationCanceledException e) when (!ct.IsCancellationRequested)
        {
            throw new AgentTimeoutException($"agentd timeout after {timeout.TotalSeconds}s", e);
        }
    }
}
