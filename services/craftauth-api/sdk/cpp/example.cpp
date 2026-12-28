// Ejemplo de uso del SDK de C++ de CraftAuth (C++17 + libcurl).
//
// Linux/macOS:  g++ -std=c++17 example.cpp -lcurl -o example && ./example
// Windows (vcpkg): instala curl:x64-windows y compila enlazando libcurl.

#include <iostream>
#include <string>

#include "craftauth.hpp"

int main() {
  const std::string API_URL = "https://craftauth-api-production.bddjf00.workers.dev";
  const std::string PUBLIC_KEY = "pk_live_TU_CLAVE_PUBLICA";
  const std::string SECRET_KEY = "sk_live_TU_CLAVE_SECRETA";  // Solo en tu servidor.

  try {
    // ---------- En la app (cliente) ----------
    craftauth::Client auth(API_URL, PUBLIC_KEY);

    craftauth::Json ping = auth.ping();
    std::cout << "Conexion: " << (ping["ok"].asBool() ? "ok" : "error") << "\n";

    craftauth::Json validation = auth.validateLicense("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo");
    std::cout << "Licencia valida: " << (validation["valid"].asBool() ? "si" : "no");
    if (!validation["valid"].asBool()) std::cout << " (" << validation["reason"].asString() << ")";
    std::cout << "\n";

    craftauth::Json activation = auth.activateLicense("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo", "PC de casa");
    std::cout << "Activaciones: " << activation["license"]["activations"].asInt() << "\n";

    craftauth::Json session = auth.login("ana@correo.com", "Password123");
    const std::string token = session["token"].asString();
    std::cout << "Sesion iniciada para " << session["user"]["email"].asString() << "\n";
    std::cout << "Usuario actual: " << auth.me(token)["user"]["email"].asString() << "\n";
    auth.logout(token);
  } catch (const craftauth::Error& error) {
    std::cerr << "CraftAuth: " << error.status << " " << error.code << " " << error.what() << "\n";
  }

  try {
    // ---------- En tu servidor (solo con la clave secreta) ----------
    craftauth::Client server(API_URL, SECRET_KEY);

    craftauth::Json created = server.createLicenses("pro", 2, 1, 0, "Cliente ejemplo");
    std::cout << "Licencia creada: " << created["licenses"][0]["key"].asString() << "\n";

    craftauth::Json user = server.createUser("nuevo@correo.com", "Password123", "Nuevo");
    std::cout << "Usuario creado: " << user["user"]["id"].asString() << "\n";
  } catch (const craftauth::Error& error) {
    std::cerr << "CraftAuth (servidor): " << error.status << " " << error.code << " " << error.what() << "\n";
  }

  return 0;
}
