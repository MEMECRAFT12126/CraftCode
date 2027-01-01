# frozen_string_literal: true

# Ejemplo de uso del SDK de CraftAuth para Ruby.
require_relative "craftauth"

auth = CraftAuth::Client.new(api_key: "pk_live_TU_CLAVE_PUBLICA")

begin
  puts "API: #{auth.ping.dig('project', 'name')}"

  session = auth.login("ana@correo.com", "Password123")
  puts "Sesión: #{session.dig('user', 'username')}"

  result = auth.activate_license("CA-XXXX-XXXX-XXXX-XXXX", "mi-equipo", "Linux")
  puts "Licencia válida: #{result['valid'] ? 'sí' : 'no'}"

  # Operaciones de servidor (solo desde tu backend con la clave secreta).
  # server = CraftAuth::Client.new(api_key: "sk_live_TU_CLAVE_SECRETA")
  # created = server.create_licenses(plan: "pro", category: "subscription", max_activations: 3, count: 5)
  # puts "Licencias creadas: #{created['licenses'].length}"
rescue CraftAuth::Error => e
  puts "Error (#{e.code}): #{e.message}"
end
