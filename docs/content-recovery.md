# Default Supabase password recovery

On 2026-11-16, the user removed the requirement for custom password recovery and chose Supabase's default recovery email. This supersedes the earlier plan to display a numeric recovery code in a custom template.

Content now exposes **Send recovery email**. Main sends only the email address to Supabase's `/auth/v1/recover` endpoint. It supplies no custom redirect, verifies no numeric code and performs no password update. The project keeps its existing default email template and redirect configuration. Content no longer exposes a `resetPassword` IPC command or a recovery-code field.

A custom email template, SMTP setup or paid-plan upgrade is not a requirement for this integration. The earlier template entitlement failure remains historical evidence, not an outstanding implementation task. No template, SMTP or billing setting was changed to make this transition.

## Default link destination

Supabase sends a recovery link and redirects the user to the configured application destination. The application at that destination must handle the recovery session and present a password-update form. Supabase does not host that form automatically. See [the Supabase password-recovery reference](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail).

The current project configuration reads `http://localhost:3000` for the Site URL, with no additional redirect allowlist. Content does not serve a reset form there. Delivery and completion through that destination are therefore still unverified. Removing the custom-code requirement does not establish end-to-end password recovery or require a new custom recovery implementation in this task.

## Verification

The focused service and Electron checks verify the email-only request, lack of a redirect override, safe provider-error reporting, signed-out privacy and absence of code-entry or reset-password capabilities. The Electron request is intercepted in the isolated test process so no recovery email is sent. Provider configuration is inspected read-only. The verification report distinguishes these checks from unverified delivery and password reset completion.

[Current verification evidence](evidence/content-default-recovery/summary.json). [Historical custom-template rejection](evidence/content-cloud-recovery/result.json).
