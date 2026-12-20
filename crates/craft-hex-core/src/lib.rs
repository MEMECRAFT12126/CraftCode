//! # craft-hex-core
//!
//! Typed, dependency-light adapters for [Hex](https://github.com/anomalyco/hex),
//! the local voice-dictation app. This crate is part of **CraftHex**
//! (CraftCode + Hex) and exists so the rest of CraftCode does not need to
//! know how Hex publishes its local API.
//!
//! What this crate does **not** do:
//!
//! - It does not link against Hex's internals. Hex is a desktop application,
//!   not a library, so we talk to its *documented local API* instead.
//! - It does not implement speech recognition. It drives the running Hex app.
//! - It does not phone home. The only network traffic it performs is HTTP/1.1
//!   over loopback to the instance described by Hex's `local-api.json`
//!   discovery file (bearer-authenticated).
//!
//! ## Attribution
//!
//! Hex is © anomalyco and licensed under the MIT license. This crate is an
//! independent implementation of the *documented public contract* (discovery
//! file plus `/health` and `/control` routes); see `docs/REUSE_MATRIX.md`.

pub mod client;
pub mod discovery;
pub mod error;
pub mod http;
pub mod protocol;
pub mod types;

pub use client::HexClient;
pub use discovery::{default_discovery_path, read_discovery, DiscoveryDocument};
pub use error::HexError;
pub use protocol::CONTROL_VERSION;
pub use types::{ControlResponse, HealthResponse};
