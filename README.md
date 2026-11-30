# herdr-config

My setup for the [Herdr](https://herdr.dev) desktop app: a Catppuccin Mocha layout with a translucent window, a pixel-sprite sidebar, a Files panel with Material icons and search, a Git panel, and a few status-bar extras. There's also a small macOS app that shows agent status in the notch.

## What's in it

| Path | What it is |
| --- | --- |
| `layouts/mocha.json` | The layout. Sidebar on the left with spaces, agents and Claude usage. Tabs and actions along the top. Panels on the right for Files, Git and Devices. Status bar along the bottom with resources and ports. |
| `themes/catppuccin-mocha.json` | The colour theme. |
| `settings.json` | Theme, font (GeistMono Nerd Font Mono, 13 px) and terminal settings. |
| `keys.json` | Key bindings. ⌘K shows every key. |
| `mods/` | Every mod the layout uses (listed below). |
| `notch-app/` | Herdr Notch, a Dynamic Island-style view of Herdr's agents in the MacBook notch. |

### Mods

Made for this setup:

- **material-files**: the Files panel, with Material file icons, file and folder search, a code preview (GitHub Dark Dimmed colours, minimap, lint results) and an Open in Zed button.
- **spaces-status** and **sprite-picker**: pixel sprites and an agent spinner on spaces. ⌘P picks a sprite.
- **chrome-hints**, **key-hints**, **pane-hints**, **tabs-hints**: key hints in the sidebar footer, the ⌘K sheet, pane headers and tabs.

Other people's mods, some changed:

- **gitview** and `gitview-*`: the Git panel, from [ChmaraX/herdr-gitview](https://github.com/ChmaraX/herdr-gitview) (MIT). I added an Open in Zed button on changed files.
- **claude-usage**: from [PostHog/herdr](https://github.com/PostHog/herdr/tree/main/claude-usage) (MIT). I made it collapsible.
- **t3-actions**, **live-ports**, **resources**: from [VladTemp27/herdr-mods](https://github.com/VladTemp27/herdr-mods) (Apache-2.0). Actions now finds `package.json` scripts and Makefile targets, and you can pin one to save it as an action.
- **better-tabs**, **better-alerts**: from [munza/herdr-mods](https://github.com/munza/herdr-mods) (Apache-2.0).
- **devices**: from [ernestjsf/herdr-devices](https://github.com/ernestjsf/herdr-devices) (MIT).
- The space sprites come from [pilmokim/herdr-pixel-spaces](https://github.com/pilmokim/herdr-pixel-spaces) (Apache-2.0).

Their licences are in `licenses/`.

## Install

The quickest way is to give the repo link to an agent running in Herdr:

> Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/sawan-swish/herdr-config

To install by hand on macOS, with Herdr open:

```sh
# 1. Font
brew install --cask font-geist-mono-nerd-font

# 2. gitview: its installer builds the binary and writes mods/gitview/config.json
git clone https://github.com/ChmaraX/herdr-gitview /tmp/herdr-gitview
/tmp/herdr-gitview/herdr-app/install.sh

# 3. This repo's files. This replaces your keys.json and settings.json; back them up first if you've changed them.
git clone https://github.com/sawan-swish/herdr-config /tmp/herdr-config
cd /tmp/herdr-config
cp -R mods/* ~/.config/herdr-app/mods/
cp layouts/* ~/.config/herdr-app/layouts/
cp themes/* ~/.config/herdr-app/themes/
cp keys.json settings.json ~/.config/herdr-app/

# 4. Better Alerts' macOS notifier (needs Xcode's command line tools)
git clone https://github.com/munza/herdr-mods /tmp/herdr-mods
sh /tmp/herdr-mods/better-alerts/helper/build.sh

# 5. Switch to the layout
herdr-app do layout.switch --name mocha
```

To build the notch app, which needs macOS 14 or later: `sh notch-app/build.sh`. It installs to `~/Applications/Herdr Notch.app` and starts it.

## Good to know

- Resources' Sleep and Wake buttons need a Hibernate mod, which isn't included.
- Open in Zed needs the `zed` command on your PATH.
- Claude usage reads Claude Code's own files under `~/.claude`.
