// CraftAuth SDK para Java 11+ (solo java.net.http y JSON incluido, sin dependencias).
// Clave pública pk_live_... para apps; clave secreta sk_live_... solo en el servidor.
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class CraftAuth {
    public static final String DEFAULT_API_URL = "https://craftauth-api-production.bddjf00.workers.dev";

    public static class CraftAuthException extends RuntimeException {
        public final int status;
        public final String code;
        public final Object body;

        public CraftAuthException(String message, int status, String code, Object body) {
            super(message);
            this.status = status;
            this.code = code;
            this.body = body;
        }
    }

    private final String apiUrl;
    private final String apiKey;
    private final String secretKey;
    private final HttpClient http;

    public CraftAuth(String apiKey) {
        this(DEFAULT_API_URL, apiKey, "");
    }

    public CraftAuth(String apiUrl, String apiKey, String secretKey) {
        if (apiKey == null || apiKey.isBlank()) {
            throw new IllegalArgumentException("apiKey es obligatorio (pk_live_... o sk_live_...)");
        }
        this.apiUrl = (apiUrl == null || apiUrl.isBlank() ? DEFAULT_API_URL : apiUrl).replaceAll("/+$", "");
        this.apiKey = apiKey;
        this.secretKey = (secretKey == null || secretKey.isBlank()) && apiKey.startsWith("sk_") ? apiKey : (secretKey == null ? "" : secretKey);
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    }

    private String requireSecret() {
        if (secretKey.isEmpty()) {
            throw new CraftAuthException("Esta operación necesita la clave secreta sk_live_...", 0, "secret_key_required", null);
        }
        return secretKey;
    }

    private static String escape(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    // ---------- Cliente ----------

    public Map<String, Object> ping() {
        return request("GET", "/v1/client/ping", null, null, apiKey);
    }

    public Map<String, Object> register(String email, String password, String name) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("email", email);
        body.put("password", password);
        if (name != null && !name.isEmpty()) body.put("name", name);
        return request("POST", "/v1/client/register", body, null, apiKey);
    }

    public Map<String, Object> login(String email, String password) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("email", email);
        body.put("password", password);
        return request("POST", "/v1/client/login", body, null, apiKey);
    }

    public Map<String, Object> me(String token) {
        return request("GET", "/v1/client/me", null, token, apiKey);
    }

    public void logout(String token) {
        request("POST", "/v1/client/logout", null, token, apiKey);
    }

    public Map<String, Object> validateLicense(String licenseKey, String deviceId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("license_key", licenseKey);
        if (deviceId != null && !deviceId.isEmpty()) body.put("device_id", deviceId);
        return request("POST", "/v1/client/license/validate", body, null, apiKey);
    }

    public Map<String, Object> activateLicense(String licenseKey, String deviceId, String deviceName) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("license_key", licenseKey);
        if (deviceId != null && !deviceId.isEmpty()) body.put("device_id", deviceId);
        if (deviceName != null && !deviceName.isEmpty()) body.put("device_name", deviceName);
        return request("POST", "/v1/client/license/activate", body, null, apiKey);
    }

    public Map<String, Object> deactivateLicense(String licenseKey, String deviceId) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("license_key", licenseKey);
        if (deviceId != null && !deviceId.isEmpty()) body.put("device_id", deviceId);
        return request("POST", "/v1/client/license/deactivate", body, null, apiKey);
    }

    // ---------- Servidor ----------

    public Map<String, Object> project() {
        return request("GET", "/v1/server/project", null, null, requireSecret());
    }

    public Map<String, Object> listLicenses() {
        return request("GET", "/v1/server/licenses", null, null, requireSecret());
    }

    /** Crea licencias. Opciones: plan, category, max_activations, expires_at, note, count. */
    public Map<String, Object> createLicenses(Map<String, Object> options) {
        Map<String, Object> body = new LinkedHashMap<>();
        if (options != null) body.putAll(options);
        if (!body.containsKey("plan")) body.put("plan", "standard");
        if (!body.containsKey("category")) body.put("category", "standard");
        if (!body.containsKey("max_activations")) body.put("max_activations", 1);
        if (!body.containsKey("count")) body.put("count", 1);
        return request("POST", "/v1/server/licenses", body, null, requireSecret());
    }

    public Map<String, Object> createLicenses() {
        return createLicenses(null);
    }

    public Map<String, Object> updateLicense(String licenseId, Map<String, Object> patch) {
        Map<String, Object> body = patch == null ? new LinkedHashMap<>() : new LinkedHashMap<>(patch);
        return request("PATCH", "/v1/server/licenses/" + escape(licenseId), body, null, requireSecret());
    }

    public Map<String, Object> revokeLicense(String licenseId) {
        Map<String, Object> patch = new LinkedHashMap<>();
        patch.put("status", "revoked");
        return updateLicense(licenseId, patch);
    }

    public Map<String, Object> reactivateLicense(String licenseId) {
        Map<String, Object> patch = new LinkedHashMap<>();
        patch.put("status", "active");
        return updateLicense(licenseId, patch);
    }

    public Map<String, Object> resetLicense(String licenseId) {
        return request("POST", "/v1/server/licenses/" + escape(licenseId) + "/reset", null, null, requireSecret());
    }

    public Map<String, Object> listActivations(String licenseId) {
        return request("GET", "/v1/server/licenses/" + escape(licenseId) + "/activations", null, null, requireSecret());
    }

    public Map<String, Object> deleteLicense(String licenseId) {
        return request("DELETE", "/v1/server/licenses/" + escape(licenseId), null, null, requireSecret());
    }

    public Map<String, Object> listUsers() {
        return request("GET", "/v1/server/users", null, null, requireSecret());
    }

    public Map<String, Object> createUser(String email, String password, String name) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("email", email);
        body.put("password", password);
        if (name != null && !name.isEmpty()) body.put("name", name);
        return request("POST", "/v1/server/users", body, null, requireSecret());
    }

    public Map<String, Object> setUserBanned(String userId, boolean banned) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("banned", banned);
        return request("PATCH", "/v1/server/users/" + escape(userId), body, null, requireSecret());
    }

    public Map<String, Object> renameUser(String userId, String name) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("name", name);
        return request("PATCH", "/v1/server/users/" + escape(userId), body, null, requireSecret());
    }

    public Map<String, Object> deleteUser(String userId) {
        return request("DELETE", "/v1/server/users/" + escape(userId), null, null, requireSecret());
    }

    // ---------- HTTP + JSON ----------

    @SuppressWarnings("unchecked")
    private Map<String, Object> request(String method, String path, Object body, String token, String key) {
        HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(apiUrl + path))
            .timeout(Duration.ofSeconds(20))
            .header("Accept", "application/json");
        if (key != null && !key.isEmpty()) builder.header("x-api-key", key);
        if (token != null && !token.isEmpty()) builder.header("Authorization", "Bearer " + token);
        if (body != null) {
            builder.header("Content-Type", "application/json");
            builder.method(method, HttpRequest.BodyPublishers.ofString(stringify(body), StandardCharsets.UTF_8));
        } else {
            builder.method(method, HttpRequest.BodyPublishers.noBody());
        }
        HttpResponse<String> response;
        try {
            response = http.send(builder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new CraftAuthException("No se pudo conectar con CraftAuth. Revisa tu conexión.", 0, "network_error", null);
        } catch (Exception error) {
            throw new CraftAuthException("No se pudo conectar con CraftAuth. Revisa tu conexión.", 0, "network_error", error.getMessage());
        }
        if (response.statusCode() == 204) return new LinkedHashMap<>();
        Object parsed = response.body() == null || response.body().isBlank() ? null : parseJson(response.body());
        Map<String, Object> data = parsed instanceof Map ? (Map<String, Object>) parsed : new LinkedHashMap<>();
        if (response.statusCode() < 200 || response.statusCode() >= 300) {
            String message = data.get("error") instanceof String ? (String) data.get("error") : "CraftAuth respondió HTTP " + response.statusCode();
            String code = data.get("code") instanceof String ? (String) data.get("code") : "";
            throw new CraftAuthException(message, response.statusCode(), code, data);
        }
        return data;
    }

    private static String stringify(Object value) {
        StringBuilder out = new StringBuilder();
        writeJson(out, value);
        return out.toString();
    }

    private static void writeJson(StringBuilder out, Object value) {
        if (value == null) {
            out.append("null");
        } else if (value instanceof String text) {
            writeString(out, text);
        } else if (value instanceof Number || value instanceof Boolean) {
            out.append(value);
        } else if (value instanceof Map<?, ?> map) {
            out.append('{');
            boolean first = true;
            for (Map.Entry<?, ?> entry : map.entrySet()) {
                if (!first) out.append(',');
                first = false;
                writeString(out, String.valueOf(entry.getKey()));
                out.append(':');
                writeJson(out, entry.getValue());
            }
            out.append('}');
        } else if (value instanceof Iterable<?> items) {
            out.append('[');
            boolean first = true;
            for (Object item : items) {
                if (!first) out.append(',');
                first = false;
                writeJson(out, item);
            }
            out.append(']');
        } else {
            writeString(out, String.valueOf(value));
        }
    }

    private static void writeString(StringBuilder out, String text) {
        out.append('"');
        for (int index = 0; index < text.length(); index++) {
            char c = text.charAt(index);
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\n' -> out.append("\\n");
                case '\r' -> out.append("\\r");
                case '\t' -> out.append("\\t");
                default -> {
                    if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
                    else out.append(c);
                }
            }
        }
        out.append('"');
    }

    private static Object parseJson(String text) {
        Parser parser = new Parser(text);
        return parser.value();
    }

    private static final class Parser {
        private final String source;
        private int index;

        Parser(String source) {
            this.source = source;
        }

        Object value() {
            skip();
            if (index >= source.length()) return null;
            char c = source.charAt(index);
            if (c == '{') return object();
            if (c == '[') return array();
            if (c == '"') return string();
            if (c == 't' && source.startsWith("true", index)) {
                index += 4;
                return Boolean.TRUE;
            }
            if (c == 'f' && source.startsWith("false", index)) {
                index += 5;
                return Boolean.FALSE;
            }
            if (c == 'n' && source.startsWith("null", index)) {
                index += 4;
                return null;
            }
            return number();
        }

        private Map<String, Object> object() {
            Map<String, Object> map = new LinkedHashMap<>();
            index++;
            skip();
            if (peek('}')) {
                index++;
                return map;
            }
            while (index < source.length()) {
                skip();
                String key = string();
                skip();
                expect(':');
                map.put(key, value());
                skip();
                if (peek(',')) {
                    index++;
                    continue;
                }
                expect('}');
                break;
            }
            return map;
        }

        private List<Object> array() {
            List<Object> list = new ArrayList<>();
            index++;
            skip();
            if (peek(']')) {
                index++;
                return list;
            }
            while (index < source.length()) {
                list.add(value());
                skip();
                if (peek(',')) {
                    index++;
                    continue;
                }
                expect(']');
                break;
            }
            return list;
        }

        private String string() {
            skip();
            expect('"');
            StringBuilder out = new StringBuilder();
            while (index < source.length()) {
                char c = source.charAt(index++);
                if (c == '"') break;
                if (c == '\\' && index < source.length()) {
                    char esc = source.charAt(index++);
                    switch (esc) {
                        case '"', '\\', '/' -> out.append(esc);
                        case 'n' -> out.append('\n');
                        case 'r' -> out.append('\r');
                        case 't' -> out.append('\t');
                        case 'b' -> out.append('\b');
                        case 'f' -> out.append('\f');
                        case 'u' -> {
                            if (index + 4 <= source.length()) {
                                out.append((char) Integer.parseInt(source.substring(index, index + 4), 16));
                                index += 4;
                            }
                        }
                        default -> out.append(esc);
                    }
                } else {
                    out.append(c);
                }
            }
            return out.toString();
        }

        private Object number() {
            int start = index;
            while (index < source.length()) {
                char c = source.charAt(index);
                if ((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E') index++;
                else break;
            }
            String raw = source.substring(start, index);
            if (raw.contains(".") || raw.contains("e") || raw.contains("E")) return Double.parseDouble(raw);
            return Long.parseLong(raw);
        }

        private void skip() {
            while (index < source.length() && Character.isWhitespace(source.charAt(index))) index++;
        }

        private boolean peek(char c) {
            return index < source.length() && source.charAt(index) == c;
        }

        private void expect(char c) {
            if (!peek(c)) throw new CraftAuthException("Respuesta JSON no válida de CraftAuth.", 0, "invalid_response", null);
            index++;
        }
    }
}
