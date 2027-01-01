# frozen_string_literal: true

# CraftAuth SDK para Ruby 2.7+ (solo librería estándar).
# Clave pública pk_live_... para apps; clave secreta sk_live_... solo en el servidor.

require "json"
require "net/http"
require "uri"

module CraftAuth
  DEFAULT_API_URL = "https://craftauth-api-production.bddjf00.workers.dev"

  class Error < StandardError
    attr_reader :status, :code, :body

    def initialize(message, status: 0, code: "", body: nil)
      super(message)
      @status = status
      @code = code
      @body = body
    end
  end

  class Client
    attr_reader :api_url

    def initialize(api_key:, api_url: DEFAULT_API_URL, secret_key: nil)
      raise ArgumentError, "api_key es obligatorio (pk_live_... o sk_live_...)" if api_key.nil? || api_key.empty?

      @api_url = api_url.sub(%r{/+$}, "")
      @api_key = api_key
      @secret_key = secret_key.to_s.empty? ? (api_key.start_with?("sk_") ? api_key : "") : secret_key
    end

    # ---------- Cliente ----------

    def ping
      request("/v1/client/ping")
    end

    def register(email, password, name = nil)
      body = { email: email, password: password }
      body[:name] = name if name && !name.empty?
      request("/v1/client/register", method: "POST", body: body)
    end

    def login(email, password)
      request("/v1/client/login", method: "POST", body: { email: email, password: password })
    end

    def me(token)
      request("/v1/client/me", token: token)
    end

    def logout(token)
      request("/v1/client/logout", method: "POST", token: token)
    end

    def validate_license(license_key, device_id = nil)
      body = { license_key: license_key }
      body[:device_id] = device_id if device_id && !device_id.empty?
      request("/v1/client/license/validate", method: "POST", body: body)
    end

    def activate_license(license_key, device_id = nil, device_name = nil)
      body = { license_key: license_key }
      body[:device_id] = device_id if device_id && !device_id.empty?
      body[:device_name] = device_name if device_name && !device_name.empty?
      request("/v1/client/license/activate", method: "POST", body: body)
    end

    def deactivate_license(license_key, device_id = nil)
      body = { license_key: license_key }
      body[:device_id] = device_id if device_id && !device_id.empty?
      request("/v1/client/license/deactivate", method: "POST", body: body)
    end

    # ---------- Servidor ----------

    def project
      request("/v1/server/project", key: require_secret)
    end

    def list_licenses
      request("/v1/server/licenses", key: require_secret)
    end

    def create_licenses(plan: "standard", category: "standard", max_activations: 1, expires_at: nil, note: nil, count: 1)
      body = { plan: plan, category: category, max_activations: max_activations, count: count }
      body[:expires_at] = expires_at unless expires_at.nil?
      body[:note] = note if note && !note.empty?
      request("/v1/server/licenses", method: "POST", body: body, key: require_secret)
    end

    def update_license(license_id, patch = {})
      body = {}
      patch.each do |key, value|
        next if value.nil? && !%i[note expires_at].include?(key.to_sym)

        mapped =
          case key.to_s
          when "maxActivations", "max_activations" then :max_activations
          when "expiresAt", "expires_at" then :expires_at
          when "status" then :status
          when "plan" then :plan
          when "category" then :category
          when "note" then :note
          end
        body[mapped] = value if mapped
      end
      request("/v1/server/licenses/#{escape(license_id)}", method: "PATCH", body: body, key: require_secret)
    end

    def revoke_license(license_id)
      update_license(license_id, status: "revoked")
    end

    def reactivate_license(license_id)
      update_license(license_id, status: "active")
    end

    def reset_license(license_id)
      request("/v1/server/licenses/#{escape(license_id)}/reset", method: "POST", key: require_secret)
    end

    def list_activations(license_id)
      request("/v1/server/licenses/#{escape(license_id)}/activations", key: require_secret)
    end

    def delete_license(license_id)
      request("/v1/server/licenses/#{escape(license_id)}", method: "DELETE", key: require_secret)
    end

    def list_users
      request("/v1/server/users", key: require_secret)
    end

    def create_user(email, password, name = nil)
      body = { email: email, password: password }
      body[:name] = name if name && !name.empty?
      request("/v1/server/users", method: "POST", body: body, key: require_secret)
    end

    def set_user_banned(user_id, banned)
      request("/v1/server/users/#{escape(user_id)}", method: "PATCH", body: { banned: banned ? true : false }, key: require_secret)
    end

    def rename_user(user_id, name)
      request("/v1/server/users/#{escape(user_id)}", method: "PATCH", body: { name: name }, key: require_secret)
    end

    def delete_user(user_id)
      request("/v1/server/users/#{escape(user_id)}", method: "DELETE", key: require_secret)
    end

    private

    def require_secret
      raise Error.new("Esta operación necesita la clave secreta sk_live_...", code: "secret_key_required") if @secret_key.empty?

      @secret_key
    end

    def escape(value)
      URI.encode_www_form_component(value.to_s).gsub("+", "%20")
    end

    def request(path, method: "GET", body: nil, token: nil, key: nil)
      uri = URI.parse("#{@api_url}#{path}")
      http = Net::HTTP.new(uri.host, uri.port)
      http.use_ssl = uri.scheme == "https"
      http.open_timeout = 10
      http.read_timeout = 20
      request_class =
        case method
        when "POST" then Net::HTTP::Post
        when "PATCH" then Net::HTTP::Patch
        when "DELETE" then Net::HTTP::Delete
        else Net::HTTP::Get
        end
      req = request_class.new(uri.request_uri)
      req["Accept"] = "application/json"
      req["x-api-key"] = key || @api_key
      req["Authorization"] = "Bearer #{token}" if token && !token.empty?
      if body
        req["Content-Type"] = "application/json"
        req.body = JSON.generate(body)
      end
      response =
        begin
          http.request(req)
        rescue StandardError => e
          raise Error.new("No se pudo conectar con CraftAuth. Revisa tu conexión.", code: "network_error", body: e.message)
        end
      return nil if response.code.to_i == 204

      data =
        begin
          JSON.parse(response.body.to_s)
        rescue JSON::ParserError
          nil
        end
      if response.code.to_i < 200 || response.code.to_i >= 300
        message = data.is_a?(Hash) && data["error"].is_a?(String) ? data["error"] : "CraftAuth respondió HTTP #{response.code}"
        code = data.is_a?(Hash) && data["code"].is_a?(String) ? data["code"] : ""
        raise Error.new(message, status: response.code.to_i, code: code, body: data)
      end
      data
    end
  end
end
