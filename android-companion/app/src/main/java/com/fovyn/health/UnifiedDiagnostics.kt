package com.fovyn.health

/** Whitelist fixed diagnostic codes; do not forward arbitrary browser text. */
private val authDiagnosticCodes=setOf(
    "bridge_unavailable","bridge_timeout","bridge_protocol","lock_timeout",
    "lease_unavailable","session_unavailable","storage_unavailable","invalid_session",
    "unsupported_storage_key","auth_timeout","network_unavailable","credentials_expired",
    "credentials_invalid","auth_service","unknown","session_missing","session_restored"
)
internal fun authDiagnosticCode(message:String):String?{
    val prefix="FOVYN_AUTH_DIAGNOSTIC:"
    if(!message.startsWith(prefix))return null
    return message.removePrefix(prefix).takeIf{it in authDiagnosticCodes}
}
