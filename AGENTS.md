# Implementation instructions

Read docs/electron-architecture-handoff.md in full. It is authoritative. Preserve the five Dune rules and all process-root boundaries including type-only edges. No sandbox bypass, broad IPC bridge, browser persistence, inline policy suppression or generated-code exemption. Coordinator owns shared contracts/configuration/dependencies/generated aggregates. Report PASS/FAIL/UNAVAILABLE honestly. Read docs/interfaces.md before changes. Current baseline and evidence are tracked in docs/implementation-status.md.
