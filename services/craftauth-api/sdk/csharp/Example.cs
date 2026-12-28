// Ejemplo de uso del SDK de C# de CraftAuth.
// Coloca CraftAuth.cs y este archivo en tu proyecto (o copia la clase Example).
// Cambia la URL, las claves y los datos por los de tu proyecto.

using CraftAuth;

const string ApiUrl = "https://craftauth-api-production.bddjf00.workers.dev";
const string PublicKey = "pk_live_TU_CLAVE_PUBLICA";
const string SecretKey = "sk_live_TU_CLAVE_SECRETA"; // Solo en tu servidor.

try
{
    // ---------- En la app (cliente) ----------
    using var auth = new CraftAuthClient(ApiUrl, PublicKey);
    Console.WriteLine("Conexión: " + (await auth.PingAsync() ? "ok" : "error"));

    var validation = await auth.ValidateLicenseAsync("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo");
    Console.WriteLine("Licencia válida: " + validation.Valid + (validation.Reason is null ? "" : $" ({validation.Reason})"));

    var activation = await auth.ActivateLicenseAsync("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo", "PC de casa");
    Console.WriteLine("Activaciones: " + activation.License?.Activations);

    var session = await auth.LoginAsync("ana@correo.com", "Password123");
    Console.WriteLine("Sesión de " + session.User.Email);
    var me = await auth.MeAsync(session.Token);
    Console.WriteLine("Usuario actual: " + me.Email);
    await auth.LogoutAsync(session.Token);

    // ---------- En tu servidor (solo con la clave secreta) ----------
    using var server = new CraftAuthClient(ApiUrl, SecretKey);

    var licencias = await server.CreateLicensesAsync(plan: "pro", maxActivations: 2, count: 1, note: "Cliente ejemplo");
    Console.WriteLine("Licencia creada: " + licencias[0].Key);

    var user = await server.CreateUserAsync("nuevo@correo.com", "Password123", "Nuevo");
    Console.WriteLine("Usuario creado: " + user.Id + " " + user.Email);
}
catch (CraftAuthException error)
{
    Console.Error.WriteLine($"CraftAuth: {error.StatusCode} {error.Code} {error.Message}");
}
