# herdr-config

My setup for the [Herdr](https://herdr.dev) desktop app: a Catppuccin Mocha layout with a translucent window, a pixel-sprite sidebar, a Files panel with Material icons and search, a Git panel, and a few status-bar extras. There's also a small macOS app that shows agent status in the notch.

## What's in it

| Path | What it is |
| --- | --- |
| `layouts/mocha.json` | The layout. Sidebar on the left with spaces, agents and Claude usage. Herdr's new-style tabs and Actions along the top, with the terminal and its pane headers (folder and branch) on one rounded sheet. Panels on the right for Files, Git and Devices. Status bar along the bottom with resources and ports. |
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

- **mocha-tabs**: Herdr's own tab bar from 0.1.19 (`sheet-tabs`, Apache-2.0, [herdrdev/herdr-app](https://github.com/herdrdev/herdr-app)), where the active tab joins the terminal below it. I changed the panel buttons to Files, Git and Devices.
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

### Set up with Claude Code

Open Claude Code in a terminal inside Herdr and paste this:

```text
Set up the Herdr config from https://github.com/sawan-swish/herdr-config on this Mac. Herdr's home is ~/.config/herdr-app (or $HERDR_APP_HOME), and Herdr must stay open.

1. Read ~/.config/herdr-app/AGENTS.md and this repo's README.md first.
2. Clone the repo to a temp folder. Before writing anything, back up ~/.config/herdr-app/keys.json, settings.json and layouts/ into ~/.config/herdr-app/backup-<date>/.
3. Tell me which of these mods reach the network, run programs or read files outside their own folder, then wait for my go-ahead.
4. Check what's installed: Homebrew, git, Xcode command line tools (xcode-select -p), and `zed` (optional). Install the font with `brew install --cask font-geist-mono-nerd-font`.
5. Install gitview first, from https://github.com/ChmaraX/herdr-gitview: run its herdr-app/install.sh. It builds the binary and writes mods/gitview/config.json.
6. Copy this repo's mods/, layouts/ and themes/ into Herdr's home. This repo's gitview files go over the ones gitview just installed. For any other mod or layout whose name is already taken, ask me before replacing it.
7. Don't overwrite my keys.json or settings.json. Merge this repo's keys into mine, and ask me about every key I already use for something else. Take the theme and font from this repo's settings.json, and ask before changing any other setting.
8. Build Better Alerts' notifier: clone https://github.com/munza/herdr-mods and run better-alerts/helper/build.sh.
9. Run `herdr-app check <mod folder>` on every mod you copied and fix anything that fails. Then run `herdr-app do layout.switch --name mocha` and confirm `herdr-app status` shows no errors.
10. Ask me whether I want the notch app (notch-app/build.sh, macOS 14+).

Finish by telling me what you installed, what you skipped, and how to undo it: ctrl-shift-l switches layouts, and the backup folder has my old files.
```

### Install by hand

On macOS, with Herdr open:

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
