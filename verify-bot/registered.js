const http = require("node:http");
const https = require("node:https");
const { Events } = require("discord.js");

const API_URL = (process.env.CRAFTCODE_API_URL || "https://craftcode-account-api-production.bddjf00.workers.dev").replace(/\/$/, "");
const BOT_TOKEN = process.env.BOT_LEVELS_TOKEN || "";
const DEFAULT_VERIFIED_ROLE_ID = process.env.DISCORD_VERIFIED_ROLE_ID || "1582603481397723216";
const SYNC_INTERVAL_MS = 60_000;
const ROLE_REASON = "Registrado en CraftCode";

let registeredIds = new Set();
let running = false;

// The registered role is the old "Verificado" role (same id, renamed by server setup).
function roleIdFor(guild) {
  const byName = guild.roles.cache.find((role) => /^(registrado|verificado)$/i.test(role.name) && !role.managed);
  if (byName) return byName.id;
  return guild.roles.cache.get(DEFAULT_VERIFIED_ROLE_ID)?.id ?? null;
}

// Uses node:https with a fresh connection: the bot's long-lived global fetch pool
// sometimes failed after an idle keep-alive connection was closed by the API.
function fetchRegisteredIds() {
  if (!BOT_TOKEN) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const url = new URL(`${API_URL}/bot/discord-members`);
    const client = url.protocol === "http:" ? http : https;
    const request = client.request(
      url,
      {
        method: "GET",
        headers: {
          authorization: `Bearer ${BOT_TOKEN}`,
          accept: "application/json",
          connection: "close",
        },
        timeout: 15_000,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          if (response.statusCode !== 200) {
            reject(new Error(`HTTP ${response.statusCode}`));
            return;
          }
          try {
            const data = JSON.parse(body);
            const users = Array.isArray(data?.users) ? data.users : [];
            resolve(new Set(users.map((entry) => (entry && typeof entry.id === "string" ? entry.id : null)).filter(Boolean)));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", reject);
    request.end();
  });
}

async function grantRegisteredRole(member) {
  if (!member || member.user?.bot) return false;
  if (!registeredIds.has(member.id)) return false;
  const roleId = roleIdFor(member.guild);
  if (!roleId || member.roles.cache.has(roleId)) return false;
  const ok = await member.roles.add(roleId, ROLE_REASON).then(() => true).catch(() => false);
  if (ok) console.log(`Rol Registrado dado a ${member.user?.tag ?? member.id}`);
  return ok;
}

// Reads the Discord accounts registered on the website and gives the registered role to
// every one of them that is in the server. Safe to run often: members that already have it are skipped.
async function syncRegisteredMembers(client, { silent = false } = {}) {
  if (running || !client?.isReady?.()) return;
  running = true;
  try {
    const ids = await fetchRegisteredIds();
    if (ids === null) return;
    registeredIds = ids;
    let granted = 0;
    for (const guild of client.guilds.cache.values()) {
      const roleId = roleIdFor(guild);
      if (!roleId) continue;
      for (const id of registeredIds) {
        const member = guild.members.cache.get(id) ?? (await guild.members.fetch(id).catch(() => null));
        if (!member || member.user?.bot || member.roles.cache.has(roleId)) continue;
        if (await grantRegisteredRole(member)) granted += 1;
      }
    }
    if (!silent || granted > 0) {
      console.log(`Registrados sincronizados: ${registeredIds.size} cuentas web, ${granted} roles nuevos`);
    }
  } catch (error) {
    console.error("No se pudieron sincronizar los registrados", error?.message ?? error, error?.cause?.message ?? "");
  } finally {
    running = false;
  }
}

function registerRegisteredSync(client) {
  client.on(Events.GuildMemberAdd, (member) => {
    if (!registeredIds.has(member.id)) return;
    const roleId = roleIdFor(member.guild);
    if (!roleId || member.roles.cache.has(roleId)) return;
    void member.roles
      .add(roleId, ROLE_REASON)
      .then(() => console.log(`Rol Registrado dado al entrar: ${member.user?.tag ?? member.id}`))
      .catch(() => {});
  });
  const timer = setInterval(() => void syncRegisteredMembers(client, { silent: true }), SYNC_INTERVAL_MS);
  timer.unref?.();
}

module.exports = { registerRegisteredSync, syncRegisteredMembers, fetchRegisteredIds, roleIdFor };
