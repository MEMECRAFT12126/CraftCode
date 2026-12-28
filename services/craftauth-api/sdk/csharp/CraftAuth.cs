// CraftAuth SDK para C# (.NET 6 o posterior). Un solo archivo, sin paquetes externos.
//
// - Clave pública (pk_live_...): para apps y webs. Solo llamadas de cliente.
// - Clave secreta (sk_live_...): solo para tu servidor. Permite crear licencias y usuarios.
//
// Ejemplo:
//   using var auth = new CraftAuthClient("https://craftauth-api-production.bddjf00.workers.dev", "pk_live_...");
//   var result = await auth.LoginAsync("ana@correo.com", "Password123");
//   Console.WriteLine(result.Token);

using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace CraftAuth;

public sealed class CraftAuthException : Exception
{
    public int StatusCode { get; }
    public string Code { get; }
    public string? ResponseBody { get; }

    public CraftAuthException(string message, int statusCode = 0, string code = "", string? responseBody = null)
        : base(message)
    {
        StatusCode = statusCode;
        Code = code;
        ResponseBody = responseBody;
    }
}

public sealed class CraftAuthUser
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("email")] public string Email { get; set; } = "";
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("banned")] public bool Banned { get; set; }
    [JsonPropertyName("created_at")] public long CreatedAt { get; set; }
    [JsonPropertyName("last_login_at")] public long? LastLoginAt { get; set; }
}

public sealed class CraftAuthAuthResult
{
    [JsonPropertyName("user")] public CraftAuthUser User { get; set; } = new();
    [JsonPropertyName("token")] public string Token { get; set; } = "";
    [JsonPropertyName("token_type")] public string TokenType { get; set; } = "Bearer";
    [JsonPropertyName("expires_at")] public long ExpiresAt { get; set; }
}

public sealed class CraftAuthLicense
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("key")] public string Key { get; set; } = "";
    [JsonPropertyName("plan")] public string Plan { get; set; } = "";
    [JsonPropertyName("status")] public string Status { get; set; } = "";
    [JsonPropertyName("max_activations")] public int MaxActivations { get; set; }
    [JsonPropertyName("expires_at")] public long? ExpiresAt { get; set; }
    [JsonPropertyName("note")] public string? Note { get; set; }
    [JsonPropertyName("activations")] public int Activations { get; set; }
    [JsonPropertyName("created_at")] public long CreatedAt { get; set; }
    [JsonPropertyName("revoked_at")] public long? RevokedAt { get; set; }
    [JsonPropertyName("updated_at")] public long UpdatedAt { get; set; }
}

public sealed class CraftAuthActivation
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("license_id")] public string LicenseId { get; set; } = "";
    [JsonPropertyName("project_id")] public string ProjectId { get; set; } = "";
    [JsonPropertyName("device_id")] public string DeviceId { get; set; } = "";
    [JsonPropertyName("device_name")] public string? DeviceName { get; set; }
    [JsonPropertyName("created_at")] public long CreatedAt { get; set; }
    [JsonPropertyName("last_seen_at")] public long LastSeenAt { get; set; }
}

public sealed class CraftAuthLicenseResult
{
    [JsonPropertyName("valid")] public bool Valid { get; set; }
    [JsonPropertyName("reason")] public string? Reason { get; set; }
    [JsonPropertyName("license")] public CraftAuthLicense? License { get; set; }
    [JsonPropertyName("activated")] public bool Activated { get; set; }
    [JsonPropertyName("activation")] public CraftAuthActivation? Activation { get; set; }
}

public sealed class CraftAuthDeactivateResult
{
    [JsonPropertyName("ok")] public bool Ok { get; set; }
    [JsonPropertyName("deactivated")] public bool Deactivated { get; set; }
}

public sealed class CraftAuthProjectCounts
{
    [JsonPropertyName("licenses")] public int Licenses { get; set; }
    [JsonPropertyName("active_licenses")] public int ActiveLicenses { get; set; }
    [JsonPropertyName("users")] public int Users { get; set; }
}

public sealed class CraftAuthProject
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("public_key")] public string PublicKey { get; set; } = "";
    [JsonPropertyName("created_at")] public long CreatedAt { get; set; }
    [JsonPropertyName("updated_at")] public long UpdatedAt { get; set; }
    [JsonPropertyName("counts")] public CraftAuthProjectCounts Counts { get; set; } = new();
}

public sealed class CraftAuthClient : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions = new()
    {
        PropertyNameCaseInsensitive = true,
    };

    private readonly HttpClient _http;
    private readonly bool _ownsHttp;

    public string ApiUrl { get; }
    public string ApiKey { get; }
    public string? SecretKey { get; }

    /// <param name="apiUrl">URL base de CraftAuth.</param>
    /// <param name="apiKey">Clave pública pk_live_... (o la secreta si es un servidor).</param>
    /// <param name="secretKey">Clave secreta sk_live_... para las funciones de servidor.</param>
    /// <param name="httpClient">HttpClient propio opcional.</param>
    public CraftAuthClient(string apiUrl, string apiKey, string? secretKey = null, HttpClient? httpClient = null)
    {
        if (string.IsNullOrWhiteSpace(apiUrl)) throw new ArgumentException("apiUrl es obligatorio", nameof(apiUrl));
        if (string.IsNullOrWhiteSpace(apiKey)) throw new ArgumentException("apiKey es obligatorio (pk_live_... o sk_live_...)", nameof(apiKey));

        ApiUrl = apiUrl.TrimEnd('/');
        ApiKey = apiKey.Trim();
        SecretKey = string.IsNullOrWhiteSpace(secretKey)
            ? (ApiKey.StartsWith("sk_", StringComparison.Ordinal) ? ApiKey : null)
            : secretKey.Trim();
        _ownsHttp = httpClient is null;
        _http = httpClient ?? new HttpClient();
    }

    private string RequireSecret()
    {
        if (string.IsNullOrEmpty(SecretKey))
        {
            throw new CraftAuthException(
                "Esta operación necesita la clave secreta sk_live_... (secretKey).",
                code: "secret_key_required");
        }
        return SecretKey!;
    }

    private static Dictionary<string, object?> Body(params (string Key, object? Value)[] pairs)
    {
        var result = new Dictionary<string, object?>();
        foreach (var (key, value) in pairs)
        {
            if (value is not null) result[key] = value;
        }
        return result;
    }

    private async Task<JsonElement> RequestAsync(
        HttpMethod method,
        string path,
        object? body = null,
        string? token = null,
        string? apiKey = null,
        CancellationToken cancellationToken = default)
    {
        using var request = new HttpRequestMessage(method, ApiUrl + path);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        request.Headers.TryAddWithoutValidation("x-api-key", apiKey ?? ApiKey);
        if (!string.IsNullOrEmpty(token))
        {
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        }
        if (body is not null)
        {
            var json = JsonSerializer.Serialize(body, JsonOptions);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }

        HttpResponseMessage response;
        try
        {
            response = await _http.SendAsync(request, cancellationToken).ConfigureAwait(false);
        }
        catch (HttpRequestException error)
        {
            throw new CraftAuthException("No se pudo conectar con CraftAuth. Revisa tu conexión.", 0, "network_error", error.Message);
        }
        catch (TaskCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            throw new CraftAuthException("CraftAuth tardó demasiado en responder.", 0, "timeout");
        }

        using (response)
        {
            var text = await response.Content.ReadAsStringAsync(cancellationToken).ConfigureAwait(false);
            if (response.StatusCode == HttpStatusCode.NoContent) return default;

            JsonElement data = default;
            if (!string.IsNullOrWhiteSpace(text))
            {
                try
                {
                    using var document = JsonDocument.Parse(text);
                    data = document.RootElement.Clone();
                }
                catch (JsonException)
                {
                    data = default;
                }
            }

            if (!response.IsSuccessStatusCode)
            {
                var code = "";
                var message = $"CraftAuth respondió HTTP {(int)response.StatusCode}";
                if (data.ValueKind == JsonValueKind.Object)
                {
                    if (data.TryGetProperty("code", out var codeElement) && codeElement.ValueKind == JsonValueKind.String)
                    {
                        code = codeElement.GetString() ?? "";
                    }
                    if (data.TryGetProperty("error", out var errorElement) && errorElement.ValueKind == JsonValueKind.String)
                    {
                        message = errorElement.GetString() ?? message;
                    }
                }
                throw new CraftAuthException(message, (int)response.StatusCode, code, text);
            }
            return data;
        }
    }

    private static T Deserialize<T>(JsonElement element)
    {
        var value = JsonSerializer.Deserialize<T>(element.GetRawText(), JsonOptions);
        return value ?? throw new CraftAuthException("Respuesta vacía de CraftAuth.");
    }

    private static IReadOnlyList<T> DeserializeList<T>(JsonElement element, string property)
    {
        if (element.ValueKind == JsonValueKind.Object &&
            element.TryGetProperty(property, out var list) &&
            list.ValueKind == JsonValueKind.Array)
        {
            return JsonSerializer.Deserialize<List<T>>(list.GetRawText(), JsonOptions) ?? new List<T>();
        }
        return Array.Empty<T>();
    }

    // ---------- Cliente (pk_live_... o sk_live_...) ----------

    /// <summary>Comprueba la conexión con la API y devuelve el proyecto.</summary>
    public async Task<bool> PingAsync(CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(HttpMethod.Get, "/v1/client/ping", cancellationToken: cancellationToken).ConfigureAwait(false);
        return data.ValueKind == JsonValueKind.Object &&
               data.TryGetProperty("ok", out var ok) &&
               ok.ValueKind == JsonValueKind.True;
    }

    /// <summary>Crea un usuario final y devuelve su sesión.</summary>
    public async Task<CraftAuthAuthResult> RegisterAsync(
        string email, string password, string? name = null, CancellationToken cancellationToken = default)
    {
        var body = Body(("email", email), ("password", password), ("name", name));
        var data = await RequestAsync(HttpMethod.Post, "/v1/client/register", body, cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthAuthResult>(data);
    }

    /// <summary>Inicia sesión de un usuario final y devuelve su sesión.</summary>
    public async Task<CraftAuthAuthResult> LoginAsync(
        string email, string password, CancellationToken cancellationToken = default)
    {
        var body = Body(("email", email), ("password", password));
        var data = await RequestAsync(HttpMethod.Post, "/v1/client/login", body, cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthAuthResult>(data);
    }

    /// <summary>Devuelve el usuario dueño del token cau_....</summary>
    public async Task<CraftAuthUser> MeAsync(string token, CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(HttpMethod.Get, "/v1/client/me", token: token, cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthUser>(data.GetProperty("user"));
    }

    /// <summary>Cierra la sesión del token cau_....</summary>
    public async Task LogoutAsync(string token, CancellationToken cancellationToken = default)
    {
        await RequestAsync(HttpMethod.Post, "/v1/client/logout", token: token, cancellationToken: cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Valida una licencia sin activarla.</summary>
    public async Task<CraftAuthLicenseResult> ValidateLicenseAsync(
        string licenseKey, string? deviceId = null, CancellationToken cancellationToken = default)
    {
        var body = Body(("license_key", licenseKey), ("device_id", deviceId));
        var data = await RequestAsync(HttpMethod.Post, "/v1/client/license/validate", body, cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthLicenseResult>(data);
    }

    /// <summary>Activa una licencia en un dispositivo.</summary>
    public async Task<CraftAuthLicenseResult> ActivateLicenseAsync(
        string licenseKey, string? deviceId = null, string? deviceName = null, CancellationToken cancellationToken = default)
    {
        var body = Body(("license_key", licenseKey), ("device_id", deviceId), ("device_name", deviceName));
        var data = await RequestAsync(HttpMethod.Post, "/v1/client/license/activate", body, cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthLicenseResult>(data);
    }

    /// <summary>Libera una activación de un dispositivo.</summary>
    public async Task<CraftAuthDeactivateResult> DeactivateLicenseAsync(
        string licenseKey, string? deviceId = null, CancellationToken cancellationToken = default)
    {
        var body = Body(("license_key", licenseKey), ("device_id", deviceId));
        var data = await RequestAsync(HttpMethod.Post, "/v1/client/license/deactivate", body, cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthDeactivateResult>(data);
    }

    // ---------- Servidor (sk_live_...) ----------

    /// <summary>Devuelve el proyecto con sus contadores.</summary>
    public async Task<CraftAuthProject> GetProjectAsync(CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(
            HttpMethod.Get, "/v1/server/project", apiKey: RequireSecret(), cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthProject>(data.GetProperty("project"));
    }

    /// <summary>Lista las licencias del proyecto.</summary>
    public async Task<IReadOnlyList<CraftAuthLicense>> ListLicensesAsync(CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(
            HttpMethod.Get, "/v1/server/licenses", apiKey: RequireSecret(), cancellationToken: cancellationToken).ConfigureAwait(false);
        return DeserializeList<CraftAuthLicense>(data, "licenses");
    }

    /// <summary>Crea una o varias licencias.</summary>
    public async Task<IReadOnlyList<CraftAuthLicense>> CreateLicensesAsync(
        string plan = "standard",
        int maxActivations = 1,
        int count = 1,
        long? expiresAt = null,
        string? note = null,
        CancellationToken cancellationToken = default)
    {
        var body = Body(
            ("plan", plan),
            ("max_activations", maxActivations),
            ("count", count),
            ("expires_at", expiresAt),
            ("note", note));
        var data = await RequestAsync(
            HttpMethod.Post, "/v1/server/licenses", body, apiKey: RequireSecret(), cancellationToken: cancellationToken).ConfigureAwait(false);
        return DeserializeList<CraftAuthLicense>(data, "licenses");
    }

    /// <summary>Modifica una licencia. Usa clearExpiry o clearNote para borrar esos campos.</summary>
    public async Task<CraftAuthLicense> UpdateLicenseAsync(
        string licenseId,
        string? status = null,
        string? plan = null,
        int? maxActivations = null,
        long? expiresAt = null,
        bool clearExpiry = false,
        string? note = null,
        bool clearNote = false,
        CancellationToken cancellationToken = default)
    {
        var body = new Dictionary<string, object?>();
        if (status is not null) body["status"] = status;
        if (plan is not null) body["plan"] = plan;
        if (maxActivations is not null) body["max_activations"] = maxActivations.Value;
        if (clearExpiry) body["expires_at"] = null;
        else if (expiresAt is not null) body["expires_at"] = expiresAt.Value;
        if (clearNote) body["note"] = null;
        else if (note is not null) body["note"] = note;

        var data = await RequestAsync(
            HttpMethod.Patch,
            $"/v1/server/licenses/{Uri.EscapeDataString(licenseId)}",
            body,
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthLicense>(data.GetProperty("license"));
    }

    /// <summary>Revoca una licencia.</summary>
    public Task<CraftAuthLicense> RevokeLicenseAsync(string licenseId, CancellationToken cancellationToken = default)
        => UpdateLicenseAsync(licenseId, status: "revoked", cancellationToken: cancellationToken);

    /// <summary>Reactiva una licencia revocada.</summary>
    public Task<CraftAuthLicense> ReactivateLicenseAsync(string licenseId, CancellationToken cancellationToken = default)
        => UpdateLicenseAsync(licenseId, status: "active", cancellationToken: cancellationToken);

    /// <summary>Libera todas las activaciones de una licencia.</summary>
    public async Task<CraftAuthDeactivateResult> ResetLicenseAsync(string licenseId, CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(
            HttpMethod.Post,
            $"/v1/server/licenses/{Uri.EscapeDataString(licenseId)}/reset",
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthDeactivateResult>(data);
    }

    /// <summary>Lista las activaciones de una licencia.</summary>
    public async Task<IReadOnlyList<CraftAuthActivation>> ListActivationsAsync(string licenseId, CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(
            HttpMethod.Get,
            $"/v1/server/licenses/{Uri.EscapeDataString(licenseId)}/activations",
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
        return DeserializeList<CraftAuthActivation>(data, "activations");
    }

    /// <summary>Elimina una licencia y sus activaciones.</summary>
    public async Task DeleteLicenseAsync(string licenseId, CancellationToken cancellationToken = default)
    {
        await RequestAsync(
            HttpMethod.Delete,
            $"/v1/server/licenses/{Uri.EscapeDataString(licenseId)}",
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Lista los usuarios finales del proyecto.</summary>
    public async Task<IReadOnlyList<CraftAuthUser>> ListUsersAsync(CancellationToken cancellationToken = default)
    {
        var data = await RequestAsync(
            HttpMethod.Get, "/v1/server/users", apiKey: RequireSecret(), cancellationToken: cancellationToken).ConfigureAwait(false);
        return DeserializeList<CraftAuthUser>(data, "users");
    }

    /// <summary>Crea un usuario final con correo y contraseña.</summary>
    public async Task<CraftAuthUser> CreateUserAsync(
        string email, string password, string? name = null, CancellationToken cancellationToken = default)
    {
        var body = Body(("email", email), ("password", password), ("name", name));
        var data = await RequestAsync(
            HttpMethod.Post, "/v1/server/users", body, apiKey: RequireSecret(), cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthUser>(data.GetProperty("user"));
    }

    /// <summary>Bloquea o desbloquea a un usuario final.</summary>
    public async Task<CraftAuthUser> SetUserBannedAsync(
        string userId, bool banned, CancellationToken cancellationToken = default)
    {
        var body = Body(("banned", banned));
        var data = await RequestAsync(
            HttpMethod.Patch,
            $"/v1/server/users/{Uri.EscapeDataString(userId)}",
            body,
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthUser>(data.GetProperty("user"));
    }

    /// <summary>Cambia el nombre de un usuario final.</summary>
    public async Task<CraftAuthUser> RenameUserAsync(
        string userId, string? name, CancellationToken cancellationToken = default)
    {
        var body = new Dictionary<string, object?> { ["name"] = name };
        var data = await RequestAsync(
            HttpMethod.Patch,
            $"/v1/server/users/{Uri.EscapeDataString(userId)}",
            body,
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
        return Deserialize<CraftAuthUser>(data.GetProperty("user"));
    }

    /// <summary>Elimina un usuario final y cierra todas sus sesiones.</summary>
    public async Task DeleteUserAsync(string userId, CancellationToken cancellationToken = default)
    {
        await RequestAsync(
            HttpMethod.Delete,
            $"/v1/server/users/{Uri.EscapeDataString(userId)}",
            apiKey: RequireSecret(),
            cancellationToken: cancellationToken).ConfigureAwait(false);
    }

    public void Dispose()
    {
        if (_ownsHttp) _http.Dispose();
    }
}
