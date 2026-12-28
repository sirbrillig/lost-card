import { Scene } from "phaser";
import {
	Events,
	Region,
	getLanternRooms,
	getRoomsInRegion,
	getRegionName,
} from "../lib/shared";
import { MainEvents } from "../lib/MainEvents";
import { getMap } from "../lib/components";
import type { Game } from "./Game";
import type { Overlay } from "./Overlay";

const lineHeight = 14;
const startHeight = 12;

class MenuItem {
	#title: string | (() => string);
	action: () => void;

	constructor(title: string | (() => string), action: () => void) {
		this.#title = title;
		this.action = action;
	}

	get title(): string {
		return typeof this.#title === "function" ? this.#title() : this.#title;
	}
}

class Menu {
	title: string;
	items: MenuItem[];

	constructor(title: string, items: MenuItem[]) {
		this.title = title;
		this.items = items;
	}
}

class MenuManager {
	#activeMenus: Menu[] = [];
	selectedItemIndex: number = 0;

	constructor(initialMenu: Menu) {
		this.#activeMenus.push(initialMenu);
	}

	getActiveMenu(): Menu | undefined {
		if (this.#activeMenus.length === 0) {
			return undefined;
		}
		return this.#activeMenus[this.#activeMenus.length - 1];
	}

	activateMenu(menu: Menu): void {
		this.#activeMenus.push(menu);
		this.selectedItemIndex = 0;
	}

	closeMenu(): void {
		this.#activeMenus.pop();
		this.selectedItemIndex = 0;
	}

	getCurrentlySelectedItem(): MenuItem | undefined {
		return this.getActiveMenu()?.items[this.selectedItemIndex];
	}

	moveSelectionDown(): void {
		const menu = this.getActiveMenu();
		if (!menu) {
			return;
		}
		this.selectedItemIndex += 1;
		if (this.selectedItemIndex >= menu.items.length) {
			this.selectedItemIndex = 0;
		}
	}

	moveSelectionUp(): void {
		const menu = this.getActiveMenu();
		if (!menu) {
			return;
		}
		this.selectedItemIndex -= 1;
		if (this.selectedItemIndex < 0) {
			this.selectedItemIndex = menu.items.length - 1;
		}
	}
}

export class Debug extends Scene {
	#selector: Phaser.GameObjects.Image | undefined;
	#titleText: Phaser.GameObjects.BitmapText | undefined;
	#menuItemText: Phaser.GameObjects.BitmapText[] = [];
	cursors: Phaser.Types.Input.Keyboard.CursorKeys;
	#menuManager: MenuManager;

	constructor() {
		super("Debug");
	}

	create() {
		this.#menuManager = new MenuManager(this.#getMainMenu());
		const initialMenu = this.#menuManager.getActiveMenu();
		if (!initialMenu) {
			throw new Error("No menu found");
		}
		// Add border and background.
		this.add
			.nineslice(5, 5, "panel4", 0, 248, 210, 8, 8, 8, 8)
			.setOrigin(0)
			.setAlpha(0.9);

		this.#renderMenu(initialMenu);
		this.#setUpControls();
	}

	#changeMenu(menu: Menu | undefined): void {
		if (!menu) {
			throw new Error("No menu found");
		}
		this.#menuManager.activateMenu(menu);
		this.#renderMenu(menu);
	}

	#goBackMenu(): void {
		this.#menuManager.closeMenu();
		const menu = this.#menuManager.getActiveMenu();
		if (!menu) {
			this.#close();
			return;
		}
		this.#renderMenu(menu);
	}

	#getGame(): Game {
		return this.scene.get("Game") as Game;
	}

	#getMainMenu(): Menu {
		const game = this.#getGame();
		const onOff = (value: boolean) => (value ? "on" : "off");
		return new Menu("Debug", [
			new MenuItem("Teleport", () => {
				this.#changeMenu(this.#getTeleportMenu());
			}),
			new MenuItem("Restore HP", () => {
				game.debugRestoreHitPoints();
				this.#close();
			}),
			new MenuItem("Gain a heart", () => {
				game.debugGainHeart();
				this.#refreshOverlay();
			}),
			new MenuItem("Gain a potion bottle", () => {
				game.debugGainPotionBottle();
				this.#refreshOverlay();
			}),
			new MenuItem("Gain all powers", () => {
				game.debugGainAllPowers();
				this.#close();
			}),
			new MenuItem("Gain all keys", () => {
				game.debugGainAllKeys();
				this.#close();
			}),
			new MenuItem("Gain all auras", () => {
				game.debugGainAllAuras();
				this.#close();
			}),
			new MenuItem("Gain an aura crystal", () => {
				game.pickUpAuraCrystal();
				this.#close();
			}),
			new MenuItem(
				() => `Invincible: ${onOff(game.isDebugInvincible())} (toggle: 2)`,
				() => {
					game.debugToggleInvincible();
					this.#refreshMenu();
				}
			),
			new MenuItem(
				() => `Darkness: ${onOff(game.isRoomDark)} (toggle: 3)`,
				() => {
					game.debugToggleDarkRoom();
					this.#refreshMenu();
				}
			),
			new MenuItem(
				() => `Hitboxes: ${onOff(game.isDebugHitboxesVisible())} (toggle: 4)`,
				() => {
					game.debugToggleHitboxes();
					this.#refreshMenu();
				}
			),
			new MenuItem("Print save data", () => {
				game.debugPrintSaveData();
				this.#close();
			}),
		]);
	}

	// Re-render the current menu in place, keeping the selection.
	#refreshMenu(): void {
		const menu = this.#menuManager.getActiveMenu();
		if (!menu) {
			return;
		}
		this.#menuItemText.forEach((text, index) => {
			text.setText(menu.items[index]?.title ?? "");
		});
	}

	#getTeleportMenu(): Menu {
		const regions: Region[] = ["MK", "CK", "IK", "PK", "FK", "SK", "FB"];
		const items = regions.map(
			(region) =>
				new MenuItem(getRegionName(region), () => {
					this.#changeMenu(this.#getTeleportMenuForRegion(region));
				})
		);
		return new Menu("Teleport to", items);
	}

	#getTeleportMenuForRegion(region: Region): Menu {
		const rooms = getRoomsInRegion(getMap(), region);
		const roomNames = rooms.map((room) => room.name);
		const items = getLanternRooms(getMap())
			.map((room) => room?.name)
			.filter((room) => {
				return roomNames.includes(room);
			})
			.map(
				(roomName) =>
					new MenuItem(roomName, () => {
						MainEvents.emit(Events.TeleportToLantern, roomName);
						this.#close();
					})
			);
		return new Menu("Teleport to", items);
	}

	#renderMenu(menu: Menu) {
		this.#titleText?.destroy();
		this.#selector?.destroy();
		this.#menuItemText?.map((text) => text.destroy());

		// Add title.
		this.#titleText = this.add
			.bitmapText(
				this.cameras.main.width / 2,
				startHeight,
				"RetroGamingWhiteSmall",
				menu.title,
				12
			)
			.setMaxWidth(this.cameras.main.width - 10)
			.setOrigin(0.5);

		// Add selector.
		this.#selector = this.add.image(
			this.cameras.main.width / 2 - 100,
			startHeight + lineHeight,
			"icons1",
			29
		);

		let y = startHeight + lineHeight;
		this.#menuItemText = menu.items.map((item) => {
			const text = this.add
				.bitmapText(
					this.cameras.main.width / 2,
					y,
					"RetroGamingWhiteSmall",
					item.title,
					12
				)
				.setMaxWidth(this.cameras.main.width - 10)
				.setOrigin(0.5);

			y += lineHeight;
			return text;
		});
	}

	#setUpControls(): void {
		const cursors = this.input.keyboard?.createCursorKeys();
		if (!cursors) {
			throw new Error("Keyboard could not be loaded");
		}
		this.cursors = cursors;
		this.input.keyboard?.on("keydown-ONE", () => {
			this.#close();
		});
		this.input.keyboard?.on("keydown-ESC", () => {
			this.#close();
		});

		this.input.gamepad?.on("down", () => {
			if (this.input.gamepad?.pad1?.A) {
				this.#confirmSelection();
			}
			if (this.input.gamepad?.pad1?.X) {
				this.#goBackMenu();
			}
			if (this.input.gamepad?.pad1?.up) {
				this.#changeSelectionBy(-1);
			}
			if (this.input.gamepad?.pad1?.down) {
				this.#changeSelectionBy(1);
			}
		});
	}

	// The Overlay is paused while this menu is open, so redraw it manually to
	// show changes made behind the menu.
	#refreshOverlay(): void {
		(this.scene.get("Overlay") as Overlay).update();
	}

	#close(): void {
		this.scene.stop();
		this.scene.resume("Game");
		this.scene.resume("Overlay");
	}

	#changeSelectionBy(change: 1 | -1) {
		if (change === 1) {
			this.#menuManager.moveSelectionDown();
		} else {
			this.#menuManager.moveSelectionUp();
		}
		this.#selector?.setPosition(
			this.#selector.x,
			lineHeight +
				startHeight +
				this.#menuManager.selectedItemIndex * lineHeight
		);
	}

	#confirmSelection() {
		const selectedItem = this.#menuManager.getCurrentlySelectedItem();
		if (!selectedItem) {
			return;
		}
		selectedItem.action();
	}

	update() {
		const upJustPressed = Phaser.Input.Keyboard.JustDown(this.cursors.up);
		const downJustPressed = Phaser.Input.Keyboard.JustDown(this.cursors.down);
		const spaceJustPressed = Phaser.Input.Keyboard.JustDown(this.cursors.space);
		const backJustPressed = Phaser.Input.Keyboard.JustDown(this.cursors.shift);

		if (upJustPressed) {
			this.#changeSelectionBy(-1);
		} else if (downJustPressed) {
			this.#changeSelectionBy(1);
		} else if (backJustPressed) {
			this.#goBackMenu();
		} else if (spaceJustPressed) {
			this.#confirmSelection();
		}
	}
}
