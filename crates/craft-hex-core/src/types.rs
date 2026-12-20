use serde::Deserialize;
use serde::Serialize;

/// `GET /health` answer.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct HealthResponse {
    /// Hex build version.
    pub version: String,
    /// Local API version (`apiVersion`), currently `2`.
    #[serde(rename = "apiVersion")]
    pub api_version: String,
}

/// A `status` reply from `POST /control`.
///
/// Hex flattens the useful payload into the same object as `status`, and
/// there are dozens of them (`dictation`, `models`, `settings`, …). Rather
/// than model every variant up front we keep the raw value alongside the
/// common fields and expose typed accessors for what we use.
#[derive(Debug, Clone)]
pub struct ControlResponse {
    /// `done`, `error`, `settings`, `models`, …
    pub status: String,
    /// Error code when `status == "error"`.
    pub code: Option<String>,
    /// Human-readable message when present.
    pub message: Option<String>,
    /// `changed` flag for idempotent mutations.
    pub changed: Option<bool>,
    /// The full JSON body, untouched.
    pub raw: serde_json::Value,
}

impl ControlResponse {
    pub(crate) fn from_value(raw: serde_json::Value) -> Result<Self, crate::error::HexError> {
        let obj = raw.as_object().ok_or_else(|| {
            crate::error::HexError::InvalidResponse("control response is not a JSON object".into())
        })?;
        let status = obj
            .get("status")
            .and_then(serde_json::Value::as_str)
            .ok_or_else(|| {
                crate::error::HexError::InvalidResponse("control response is missing `status`".into())
            })?
            .to_owned();
        let code = obj.get("code").and_then(serde_json::Value::as_str).map(ToOwned::to_owned);
        let message = obj
            .get("message")
            .and_then(serde_json::Value::as_str)
            .map(ToOwned::to_owned);
        let changed = obj.get("changed").and_then(serde_json::Value::as_bool);
        Ok(Self {
            status,
            code,
            message,
            changed,
            raw,
        })
    }

    /// True when the command ran, or was a no-op the app tolerated.
    pub fn is_done(&self) -> bool {
        self.status == "done"
    }
}

/// Body of `POST /control`: `{"version": 6, "command": ..., ...params}`.
#[derive(Debug, Serialize)]
pub struct ControlRequest {
    pub version: u8,
    pub command: String,
    #[serde(flatten)]
    pub params: serde_json::Map<String, serde_json::Value>,
}

impl ControlRequest {
    pub fn new(command: &str, params: serde_json::Map<String, serde_json::Value>) -> Self {
        Self {
            version: crate::protocol::CONTROL_VERSION,
            command: command.to_owned(),
            params,
        }
    }
}
