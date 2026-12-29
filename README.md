# BoxStick

Drive the machines in Dirt Town with your RadioMaster radio. BoxStick reads the radio over USB, shows itself to the game as an Xbox controller, and gives every machine its own controls. It should also work in Farming Simulator and other games that take a controller, but that hasn't been tested yet. Made by TREISPE.

![The Live page](pictures/live.png)

## What it does

- Shows your radio with what every joystick, switch, dial and button does on the machine you are in. Click one to change it.
- Finds out by itself which machine you are in, once you have shown it each machine.
- Knows which attachment is on, such as the rock claw or the planing bucket, and each one can have its own controls.
- Lists what the game can do on each machine, and what isn't on your radio yet.
- Checks what your radio really sends, and explains how to fix it when something is missing or mixed up.
- Lets go when you touch the mouse or keyboard, and takes over again when you move a joystick.

## Radios

| Radio | Tested |
|---|---|
| Boxer | Yes, on a real radio |
| Pocket, Zorro, TX12, TX15, TX16S, TX16S MK3, GX10, GX12, GX15, T8L | Only simulated. Please open an issue and tell me how it goes |

The dials and sliders work on every radio in the list except the T8L, which has none. The trim buttons work on the Boxer, TX12, Zorro and Pocket.

## Start

You need Windows 10 or 11.

1. Open **Releases**, download `BoxStick.zip` from the newest one, and unpack it.
2. Run `setup.bat` once. It installs Python 3.12, three Python packages, and the ViGEmBus driver that makes the virtual Xbox controller. Windows asks for your permission.
3. Restart the PC if the driver was new.
4. Connect the radio and choose **USB Joystick** on its screen.
5. Run `start.bat`, and follow **Guides** in the window.

In Dirt Town, open the settings, go to **Controls**, and set the radio itself to **Off**. Otherwise the game reads it twice.

![The guides](pictures/guides.png)

## Other games

BoxStick was made for Dirt Town, and that is the only game it has been tested in. To other games it looks like a normal Xbox controller, and it can also press keyboard keys, so it should work in most games that take a controller or joystick. For example:

| Kind of game | Examples | Tested |
|---|---|---|
| Digging and building | Dirt Town | Yes |
| Farming | Farming Simulator | Not yet |
| Construction | Construction Simulator | Not yet |
| Trucks and off-road | SnowRunner, Euro Truck Simulator 2 | Not yet |
| Flying | Microsoft Flight Simulator | Not yet |

In another game, add a machine of your own, choose what each joystick, switch and dial does, and set the same controls in the game. The ready-made controls, and finding out by itself which machine and attachment you have, are made for Dirt Town.

If you try one, please open an issue and tell me how it goes.

## Good to know

- The first time you're in a machine, press its key: F8 Rampant, F9 Loader, F10 Dozer, F11 Hauler, F12 Excavator. You can add machines of your own.
- BoxStick recognises the machine by looking at the name on your screen, and the attachment by reading Dirt Town's own log file. Nothing of that leaves your PC.
- **Updates:** once a day BoxStick asks GitHub whether there is a newer version. When there is, a bar shows it, and one click installs it. Your controls and settings stay, and the version before goes in `backups`. You can switch this off in Settings.
- The list of what the game can do comes from guides on the web, so a few things may be missing or wrong. Dirt Town also changes keys in updates.
- Your settings are in `boxer_mapper_config.json`, next to the program.

![What the game can do](pictures/game.png)

## Made with AI

Most of the work on BoxStick, the code and the texts, was done with Claude, an AI made by Anthropic. The ideas, and the testing on a real radio, are by TREISPE. BoxStick comes as it is, without any warranty. If something is wrong, please open an issue.

## Support

BoxStick is free. If it helps you, you can [support it on Ko-fi](https://ko-fi.com/treispe).

## Licence

MIT, see [LICENSE](LICENSE). The typeface is Archivo, under the SIL Open Font License (`boxer/web/fonts/OFL.txt`).

BoxStick isn't made or endorsed by RadioMaster, EdgeTX, Anthropic or the makers of Dirt Town or any other game named here. The names only say what it works with.
