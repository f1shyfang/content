# Launch Content on the configured WSL host

This guide applies to the user-local setup completed on 16 November 2026. A fresh clone does not install the launcher or keyring.

## Start the app

1. Run `~/.local/bin/content`, or open the **Content** desktop entry.
2. If GNOME prompts you to unlock the keyring, enter the keyring password you chose during setup. Keep that password out of scripts and configuration.
3. Select **Remember this device**, then sign in or create an account in Content.
4. Open a project and save your work before closing the app. On the next launch, Content restores the remembered account and last active project section.

The launcher starts `content-keyring.service` and the hardened packaged app with cloud and live AI enabled. The opening Account panel reports **Assistance is available.** Email delivery setup remains deferred. Default password recovery has been verified for a team mailbox; general-user delivery has not been configured. See [recovery scope](content-recovery.md).

The launcher uses the existing ignored `.env.local` and `artifacts/content-cloud.env` in `/home/micha/.codex/worktrees/ddb8/content`. Keep that checkout available, or update the launcher paths when moving it. For continuity, the renamed Content app keeps its existing persistent profile at `~/.config/dune-desktop`; development uses a separate profile. Device-only projects are not automatically migrated between profiles or into cloud accounts.

## Maintain the keyring

The user service is enabled for the systemd user default target. The user-local D-Bus service files select GNOME Keyring and its password dialog. To inspect the service, run:

```sh
systemctl --user status content-keyring.service
```

The encrypted collection is `~/.local/share/keyrings/Default_keyring.keyring`, with mode `0600` inside a mode-`0700` directory. Preserve this collection because saved Content credentials depend on it. A fresh WSL session may require you to unlock it again.

Ubuntu packages were downloaded with APT and extracted under `~/.local/lib/content-keyring/root`. No system package or global library-path setting changed. Normal system upgrades do not update these local copies. When applying security updates, refresh the extracted packages from Ubuntu, restart the user service and unlock the keyring. Package versions and hashes are retained in the [host setup evidence](evidence/content-keyring-host/summary.json).

## Verified scope

The host follow-up recorded these results:

| Check | Result |
| --- | --- |
| Electron 45.3.2 protected storage | PASS, selected `gnome_libsecret` |
| User service enabled | PASS |
| Service restart locks the keyring | PASS |
| User unlock and decryption in a new Electron process | PASS |
| Hardened app launch with cloud and live AI configuration | PASS |
| Remember this device control | PASS, enabled and selected |
| Full WSL reboot | UNAVAILABLE, not performed |
| Account sign-in during this host follow-up | UNAVAILABLE, left to the user |
| General-user email delivery | DEFERRED |

The user entered the keyring password directly in the GNOME dialogs. The temporary synthetic probe item and ciphertext were removed after verification. The host follow-up tested protected storage and app startup; the separate [session acceptance evidence](content-sessions.md) covers remembered account sign-in, project restoration and the combined cloud and live AI workflow.
