// Ejemplo de uso del SDK de CraftAuth para Java.
// Compila junto a CraftAuth.java: javac CraftAuth.java Example.java && java Example
import java.util.LinkedHashMap;
import java.util.Map;

public class Example {
    public static void main(String[] args) {
        CraftAuth auth = new CraftAuth("pk_live_TU_CLAVE_PUBLICA");

        try {
            Map<String, Object> ping = auth.ping();
            System.out.println("API conectada: " + ping.get("project"));

            Map<String, Object> session = auth.login("ana@correo.com", "Password123");
            System.out.println("Sesión: " + session.get("user"));

            Map<String, Object> result = auth.activateLicense("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo", "Windows");
            System.out.println("Licencia válida: " + result.get("valid"));

            // Operaciones de servidor (solo desde tu backend con la clave secreta).
            // CraftAuth server = new CraftAuth("sk_live_TU_CLAVE_SECRETA");
            // Map<String, Object> options = new LinkedHashMap<>();
            // options.put("plan", "pro");
            // options.put("category", "subscription");
            // options.put("max_activations", 3);
            // options.put("count", 5);
            // options.put("note", "Pedido 1042");
            // System.out.println(server.createLicenses(options));
        } catch (CraftAuth.CraftAuthException error) {
            System.out.println("Error (" + error.code + "): " + error.getMessage());
        }
    }
}
