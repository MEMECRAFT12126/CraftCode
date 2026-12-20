//! Wire-level constants for the Hex local API (version 6 control protocol).

/// Control protocol version expected by Hex's `/control` route.
pub const CONTROL_VERSION: u8 = 6;

/// Maximum response body accepted from the local API (1 MiB, as documented
/// by Hex's control CLI). Anything larger is rejected.
pub const MAX_RESPONSE_BYTES: usize = 1024 * 1024;

/// Default timeout for ordinary local API calls.
pub const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(10);

/// The `/health` route is cheap; give it a shorter leash when probing.
pub const HEALTH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(3);
