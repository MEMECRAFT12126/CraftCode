// CraftAuth SDK para C++17 (un solo archivo de cabecera, depende de libcurl).
//
// - Clave pública (pk_live_...): para apps y webs. Solo llamadas de cliente.
// - Clave secreta (sk_live_...): solo para tu servidor. Permite crear licencias y usuarios.
//
// Compilar un ejemplo (Linux/macOS):
//   g++ -std=c++17 example.cpp -lcurl -o example
// En Windows con vcpkg: instala curl (x64-windows) y enlaza libcurl.
//
// Ejemplo:
//   craftauth::Client auth("https://craftauth-api-production.bddjf00.workers.dev", "pk_live_...");
//   craftauth::Json session = auth.login("ana@correo.com", "Password123");
//   std::string token = session["token"].asString();

#pragma once

#include <curl/curl.h>

#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <map>
#include <sstream>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace craftauth {

class Json {
 public:
  enum class Type { Null, Bool, Number, String, Array, Object };

  Type type = Type::Null;
  bool boolean = false;
  double number = 0;
  std::string string;
  std::vector<Json> array;
  std::map<std::string, Json> object;

  Json() = default;
  explicit Json(bool value) : type(Type::Bool), boolean(value) {}
  explicit Json(int value) : type(Type::Number), number(static_cast<double>(value)) {}
  explicit Json(long long value) : type(Type::Number), number(static_cast<double>(value)) {}
  explicit Json(double value) : type(Type::Number), number(value) {}
  explicit Json(const char* value) : type(Type::String), string(value) {}
  explicit Json(const std::string& value) : type(Type::String), string(value) {}

  bool isNull() const { return type == Type::Null; }
  bool isBool() const { return type == Type::Bool; }
  bool isNumber() const { return type == Type::Number; }
  bool isString() const { return type == Type::String; }
  bool isArray() const { return type == Type::Array; }
  bool isObject() const { return type == Type::Object; }

  bool asBool() const { return type == Type::Bool ? boolean : false; }
  double asNumber() const { return type == Type::Number ? number : 0; }
  long long asInt() const { return type == Type::Number ? static_cast<long long>(number) : 0; }
  const std::string& asString() const {
    static const std::string empty;
    return type == Type::String ? string : empty;
  }

  bool contains(const std::string& key) const {
    return type == Type::Object && object.find(key) != object.end();
  }
  const Json& at(const std::string& key) const {
    static const Json empty;
    if (type != Type::Object) return empty;
    auto it = object.find(key);
    return it == object.end() ? empty : it->second;
  }
  const Json& operator[](const std::string& key) const { return at(key); }
  const Json& operator[](std::size_t index) const {
    static const Json empty;
    return (type == Type::Array && index < array.size()) ? array[index] : empty;
  }
  std::size_t size() const { return type == Type::Array ? array.size() : (type == Type::Object ? object.size() : 0); }
  const std::vector<Json>& items() const { return array; }

  static Json parse(const std::string& text);
  std::string dump() const;
};

namespace detail {

inline void appendUtf8(std::string& out, unsigned int cp) {
  if (cp <= 0x7F) {
    out += static_cast<char>(cp);
  } else if (cp <= 0x7FF) {
    out += static_cast<char>(0xC0 | (cp >> 6));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  } else if (cp <= 0xFFFF) {
    out += static_cast<char>(0xE0 | (cp >> 12));
    out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  } else {
    out += static_cast<char>(0xF0 | (cp >> 18));
    out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
    out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
    out += static_cast<char>(0x80 | (cp & 0x3F));
  }
}

class Parser {
 public:
  explicit Parser(const std::string& text) : text_(text) {}

  Json parseDocument() {
    skipWhitespace();
    Json value = parseValue();
    skipWhitespace();
    if (pos_ != text_.size()) fail("texto sobrante");
    return value;
  }

 private:
  const std::string& text_;
  std::size_t pos_ = 0;

  [[noreturn]] void fail(const char* message) const {
    throw std::runtime_error(std::string("JSON inválido: ") + message);
  }
  void skipWhitespace() {
    while (pos_ < text_.size()) {
      char c = text_[pos_];
      if (c == ' ' || c == '\n' || c == '\r' || c == '\t') {
        ++pos_;
      } else {
        break;
      }
    }
  }
  char peek() const { return pos_ < text_.size() ? text_[pos_] : '\0'; }
  char take() {
    if (pos_ >= text_.size()) fail("fin inesperado");
    return text_[pos_++];
  }
  bool consume(const char* literal) {
    const std::size_t length = std::strlen(literal);
    if (text_.compare(pos_, length, literal) == 0) {
      pos_ += length;
      return true;
    }
    return false;
  }

  unsigned int parseHex4() {
    if (pos_ + 4 > text_.size()) fail("escape unicode incompleto");
    unsigned int value = 0;
    for (int i = 0; i < 4; ++i) {
      char c = text_[pos_++];
      value <<= 4;
      if (c >= '0' && c <= '9') value |= static_cast<unsigned int>(c - '0');
      else if (c >= 'a' && c <= 'f') value |= static_cast<unsigned int>(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') value |= static_cast<unsigned int>(c - 'A' + 10);
      else fail("hex inválido");
    }
    return value;
  }

  std::string parseString() {
    if (take() != '"') fail("se esperaba una cadena");
    std::string out;
    while (true) {
      if (pos_ >= text_.size()) fail("cadena sin cerrar");
      unsigned char c = static_cast<unsigned char>(text_[pos_++]);
      if (c == '"') break;
      if (c != '\\') {
        out += static_cast<char>(c);
        continue;
      }
      char esc = take();
      switch (esc) {
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'u': {
          unsigned int cp = parseHex4();
          if (cp >= 0xD800 && cp <= 0xDBFF && pos_ + 1 < text_.size() && text_[pos_] == '\\' && text_[pos_ + 1] == 'u') {
            pos_ += 2;
            unsigned int low = parseHex4();
            if (low >= 0xDC00 && low <= 0xDFFF) cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
          }
          appendUtf8(out, cp);
          break;
        }
        default: fail("escape inválido");
      }
    }
    return out;
  }

  Json parseNumber() {
    const char* start = text_.c_str() + pos_;
    char* end = nullptr;
    double value = std::strtod(start, &end);
    if (end == start) fail("número inválido");
    pos_ += static_cast<std::size_t>(end - start);
    return Json(value);
  }

  Json parseArray() {
    Json result;
    result.type = Json::Type::Array;
    take();
    skipWhitespace();
    if (peek() == ']') {
      take();
      return result;
    }
    while (true) {
      skipWhitespace();
      result.array.push_back(parseValue());
      skipWhitespace();
      char c = take();
      if (c == ']') break;
      if (c != ',') fail("se esperaba ',' o ']'");
    }
    return result;
  }

  Json parseObject() {
    Json result;
    result.type = Json::Type::Object;
    take();
    skipWhitespace();
    if (peek() == '}') {
      take();
      return result;
    }
    while (true) {
      skipWhitespace();
      if (peek() != '"') fail("se esperaba una clave");
      std::string key = parseString();
      skipWhitespace();
      if (take() != ':') fail("se esperaba ':'");
      skipWhitespace();
      result.object[key] = parseValue();
      skipWhitespace();
      char c = take();
      if (c == '}') break;
      if (c != ',') fail("se esperaba ',' o '}'");
    }
    return result;
  }

  Json parseValue() {
    skipWhitespace();
    char c = peek();
    if (c == '{') return parseObject();
    if (c == '[') return parseArray();
    if (c == '"') return Json(parseString());
    if (consume("true")) return Json(true);
    if (consume("false")) return Json(false);
    if (consume("null")) return Json();
    if (c == '-' || (c >= '0' && c <= '9')) return parseNumber();
    fail("valor inesperado");
  }
};

}  // namespace detail

inline Json Json::parse(const std::string& text) {
  return detail::Parser(text).parseDocument();
}

inline std::string Json::dump() const {
  switch (type) {
    case Type::Null:
      return "null";
    case Type::Bool:
      return boolean ? "true" : "false";
    case Type::Number: {
      std::ostringstream stream;
      stream.precision(17);
      stream << number;
      return stream.str();
    }
    case Type::String: {
      std::string out = "\"";
      for (unsigned char c : string) {
        switch (c) {
          case '"': out += "\\\""; break;
          case '\\': out += "\\\\"; break;
          case '\b': out += "\\b"; break;
          case '\f': out += "\\f"; break;
          case '\n': out += "\\n"; break;
          case '\r': out += "\\r"; break;
          case '\t': out += "\\t"; break;
          default:
            if (c < 0x20) {
              char buffer[7];
              std::snprintf(buffer, sizeof(buffer), "\\u%04x", c);
              out += buffer;
            } else {
              out += static_cast<char>(c);
            }
        }
      }
      out += "\"";
      return out;
    }
    case Type::Array: {
      std::string out = "[";
      for (std::size_t i = 0; i < array.size(); ++i) {
        if (i > 0) out += ",";
        out += array[i].dump();
      }
      out += "]";
      return out;
    }
    case Type::Object: {
      std::string out = "{";
      bool first = true;
      for (const auto& entry : object) {
        if (!first) out += ",";
        first = false;
        out += Json(entry.first).dump();
        out += ":";
        out += entry.second.dump();
      }
      out += "}";
      return out;
    }
  }
  return "null";
}

class Error : public std::runtime_error {
 public:
  long status;
  std::string code;
  std::string body;

  Error(const std::string& message, long status_ = 0, const std::string& code_ = "", const std::string& body_ = "")
      : std::runtime_error(message), status(status_), code(code_), body(body_) {}
};

class Client {
 public:
  Client(std::string baseUrl, std::string apiKey, std::string secretKey = "")
      : baseUrl_(trimSlash(std::move(baseUrl))), apiKey_(std::move(apiKey)), secretKey_(std::move(secretKey)) {
    if (baseUrl_.empty()) throw std::invalid_argument("baseUrl es obligatorio");
    if (apiKey_.empty()) throw std::invalid_argument("apiKey es obligatorio (pk_live_... o sk_live_...)");
    if (secretKey_.empty() && apiKey_.rfind("sk_", 0) == 0) secretKey_ = apiKey_;
  }

  const std::string& apiUrl() const { return baseUrl_; }

  // ---------- Cliente (pk_live_... o sk_live_...) ----------

  Json ping() const { return request("GET", "/v1/client/ping"); }

  Json registerUser(const std::string& email, const std::string& password, const std::string& name = "") const {
    Json body = makeObject();
    body.object["email"] = Json(email);
    body.object["password"] = Json(password);
    if (!name.empty()) body.object["name"] = Json(name);
    return request("POST", "/v1/client/register", &body);
  }

  Json login(const std::string& email, const std::string& password) const {
    Json body = makeObject();
    body.object["email"] = Json(email);
    body.object["password"] = Json(password);
    return request("POST", "/v1/client/login", &body);
  }

  Json me(const std::string& userToken) const { return request("GET", "/v1/client/me", nullptr, &userToken); }

  Json logout(const std::string& userToken) const { return request("POST", "/v1/client/logout", nullptr, &userToken); }

  Json validateLicense(const std::string& licenseKey, const std::string& deviceId = "default") const {
    Json body = makeObject();
    body.object["license_key"] = Json(licenseKey);
    body.object["device_id"] = Json(deviceId);
    return request("POST", "/v1/client/license/validate", &body);
  }

  Json activateLicense(const std::string& licenseKey, const std::string& deviceId = "default",
                       const std::string& deviceName = "") const {
    Json body = makeObject();
    body.object["license_key"] = Json(licenseKey);
    body.object["device_id"] = Json(deviceId);
    if (!deviceName.empty()) body.object["device_name"] = Json(deviceName);
    return request("POST", "/v1/client/license/activate", &body);
  }

  Json deactivateLicense(const std::string& licenseKey, const std::string& deviceId = "default") const {
    Json body = makeObject();
    body.object["license_key"] = Json(licenseKey);
    body.object["device_id"] = Json(deviceId);
    return request("POST", "/v1/client/license/deactivate", &body);
  }

  // ---------- Servidor (sk_live_...) ----------

  Json project() const { return request("GET", "/v1/server/project", nullptr, nullptr, true); }

  Json listLicenses() const { return request("GET", "/v1/server/licenses", nullptr, nullptr, true); }

  Json createLicenses(const std::string& plan = "standard", int maxActivations = 1, int count = 1,
                      long long expiresAt = 0, const std::string& note = "") const {
    Json body = makeObject();
    body.object["plan"] = Json(plan);
    body.object["max_activations"] = Json(maxActivations);
    body.object["count"] = Json(count);
    if (expiresAt > 0) body.object["expires_at"] = Json(expiresAt);
    if (!note.empty()) body.object["note"] = Json(note);
    return request("POST", "/v1/server/licenses", &body, nullptr, true);
  }

  /** Modifica una licencia. `fields` es un objeto JSON con status, plan, max_activations, expires_at o note. */
  Json updateLicense(const std::string& licenseId, const Json& fields) const {
    return request("PATCH", "/v1/server/licenses/" + licenseId, &fields, nullptr, true);
  }

  Json revokeLicense(const std::string& licenseId) const {
    Json body = makeObject();
    body.object["status"] = Json("revoked");
    return updateLicense(licenseId, body);
  }

  Json reactivateLicense(const std::string& licenseId) const {
    Json body = makeObject();
    body.object["status"] = Json("active");
    return updateLicense(licenseId, body);
  }

  Json resetLicense(const std::string& licenseId) const {
    return request("POST", "/v1/server/licenses/" + licenseId + "/reset", nullptr, nullptr, true);
  }

  Json listActivations(const std::string& licenseId) const {
    return request("GET", "/v1/server/licenses/" + licenseId + "/activations", nullptr, nullptr, true);
  }

  Json deleteLicense(const std::string& licenseId) const {
    return request("DELETE", "/v1/server/licenses/" + licenseId, nullptr, nullptr, true);
  }

  Json listUsers() const { return request("GET", "/v1/server/users", nullptr, nullptr, true); }

  Json createUser(const std::string& email, const std::string& password, const std::string& name = "") const {
    Json body = makeObject();
    body.object["email"] = Json(email);
    body.object["password"] = Json(password);
    if (!name.empty()) body.object["name"] = Json(name);
    return request("POST", "/v1/server/users", &body, nullptr, true);
  }

  Json setUserBanned(const std::string& userId, bool banned) const {
    Json body = makeObject();
    body.object["banned"] = Json(banned);
    return request("PATCH", "/v1/server/users/" + userId, &body, nullptr, true);
  }

  Json deleteUser(const std::string& userId) const {
    return request("DELETE", "/v1/server/users/" + userId, nullptr, nullptr, true);
  }

 private:
  std::string baseUrl_;
  std::string apiKey_;
  std::string secretKey_;

  static std::string trimSlash(std::string value) {
    while (!value.empty() && value.back() == '/') value.pop_back();
    return value;
  }

  static Json makeObject() {
    Json value;
    value.type = Json::Type::Object;
    return value;
  }

  std::string requireSecret() const {
    if (secretKey_.empty()) {
      throw Error("Esta operación necesita la clave secreta sk_live_... (secretKey).", 0, "secret_key_required");
    }
    return secretKey_;
  }

  static void ensureCurl() {
    static const bool initialized = []() {
      curl_global_init(CURL_GLOBAL_DEFAULT);
      return true;
    }();
    (void)initialized;
  }

  static std::size_t writeCallback(char* ptr, std::size_t size, std::size_t count, void* userdata) {
    const std::size_t total = size * count;
    static_cast<std::string*>(userdata)->append(ptr, total);
    return total;
  }

  Json request(const std::string& method, const std::string& path, const Json* body = nullptr,
               const std::string* token = nullptr, bool server = false) const {
    ensureCurl();
    const std::string key = server ? requireSecret() : apiKey_;
    CURL* handle = curl_easy_init();
    if (handle == nullptr) throw Error("No se pudo iniciar libcurl", 0, "curl_error");

    const std::string url = baseUrl_ + path;
    const std::string payload = body != nullptr ? body->dump() : "";
    std::string responseBody;
    struct curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, ("x-api-key: " + key).c_str());
    headers = curl_slist_append(headers, "accept: application/json");
    std::string authorization;
    if (token != nullptr && !token->empty()) {
      authorization = "Authorization: Bearer " + *token;
      headers = curl_slist_append(headers, authorization.c_str());
    }
    if (body != nullptr) headers = curl_slist_append(headers, "content-type: application/json");

    curl_easy_setopt(handle, CURLOPT_URL, url.c_str());
    curl_easy_setopt(handle, CURLOPT_CUSTOMREQUEST, method.c_str());
    curl_easy_setopt(handle, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(handle, CURLOPT_WRITEFUNCTION, &Client::writeCallback);
    curl_easy_setopt(handle, CURLOPT_WRITEDATA, &responseBody);
    curl_easy_setopt(handle, CURLOPT_TIMEOUT, 25L);
    curl_easy_setopt(handle, CURLOPT_FOLLOWLOCATION, 1L);
    if (body != nullptr) {
      curl_easy_setopt(handle, CURLOPT_POSTFIELDS, payload.c_str());
      curl_easy_setopt(handle, CURLOPT_POSTFIELDSIZE, static_cast<long>(payload.size()));
    }

    const CURLcode result = curl_easy_perform(handle);
    long status = 0;
    curl_easy_getinfo(handle, CURLINFO_RESPONSE_CODE, &status);
    curl_slist_free_all(headers);
    curl_easy_cleanup(handle);

    if (result != CURLE_OK) {
      throw Error(std::string("No se pudo conectar con CraftAuth: ") + curl_easy_strerror(result), 0, "network_error");
    }

    Json json;
    if (!responseBody.empty()) {
      try {
        json = Json::parse(responseBody);
      } catch (const std::exception&) {
        json = Json();
      }
    }
    if (status >= 400 || status == 0) {
      std::string message = "CraftAuth respondió HTTP " + std::to_string(status);
      std::string code;
      if (json.isObject()) {
        if (json["error"].isString()) message = json["error"].asString();
        if (json["code"].isString()) code = json["code"].asString();
      }
      throw Error(message, status, code, responseBody);
    }
    return json;
  }
};

}  // namespace craftauth
