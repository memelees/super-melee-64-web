# Licensing and distribution scope

Copyright (C) 2026 Super Melee 64 contributors.

The original Super Melee 64 integration code, build and installation tools,
tests, documentation and original branding authored for this project are
licensed under **GPL-3.0-or-later**, unless a file carries a different notice.
The full GNU General Public License version 3 is in [LICENSE](LICENSE).
You may use version 3 or, at your option, any later version.

## Browser integration

This licence covers the contributors’ original browser code and changes, including
the build scripts and Adventure integration. The [source repository](https://github.com/memelees/super-melee-64-web)
contains the changes, dependency lock file and build instructions. See the
[deployment history](https://github.com/memelees/super-melee-64-web/actions)
for the source revision used by each Pages build.

You may study, change and share covered work, including commercially, under
the GPL. Private changes need not be published. When redistributing covered
work, retain applicable notices and identify changes and dates. For web
distribution of covered object code, provide equivalent access to the matching
corresponding source, including the build scripts, as described in
[GPL section 6](LICENSE).

## Adventure engine

The [pinned web port](https://github.com/zalo/sm64coopdx/tree/1277ec162448cbb8944100a8411ec6bb394c9d10)
has no repository-wide redistribution licence. It includes decompiled game code
and SDK headers with Silicon Graphics and Nintendo notices. This build excludes
`lib/src/guLookAtRef.c`. Permission to redistribute the remaining upstream
material, including compiled copies and localisation files, remains unresolved.
Review the upstream rights before redistributing it. A public checkout alone
does not establish permission. See [GitHub’s licensing guidance](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository).

The [engine component notices](engine/THIRD-PARTY-NOTICES.txt) apply to
individual libraries. Keep them with the engine. The [original native project](https://github.com/memelees/super-melee-64)
limits its release assets to reviewed sources and build kits and excludes
locally built engine binaries. Its GPL grant covers its original contributions.

## Melee engine

The [upstream licence notice](melee/NOTICES.txt) identifies Melee-PC's port code as GPL-3.0-or-later and excludes the decompiled game code under `src/melee/` and `src/sysdolphin/`. The notice grants no permission to redistribute that code. The compiled simulation includes both components. This project supplies the [adapter and matching source instructions](melee/README.md). The original browser additions are dated 15 December 2026. See also the [PowerPC interpreter licence](melee/GPL-2.0.txt).

## Other material

Third-party code, patch context, characters, game data, music and trademarks
retain their respective ownership and terms. This project grants no rights to
the cartridge, disc, extracted content or Team Akaneia’s roster delta.
[Credits and notices](NOTICES.md) identify the libraries, fonts, mod sources
and separate redistribution question for that delta.
