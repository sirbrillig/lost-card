import { Scene } from "phaser";
import {
	getFoundAuras,
	getIconForCard,
	getActiveAuras,
	activateAura,
	deactivateAura,
	isAuraActive,
	getButtonNames,
	getAuraDescription,
	getCardNameForPower,
	Auras,
} from "../lib/shared";
import { config } from "../lib/config";

const topPadding = 0;
const auraTopPadding = 58;
const auraLeftPadding = 30;
const itemSize = 17;
const selectorLeftPadding = 15;
const selectorTopPadding = 14;

class Aura {
	image: Phaser.GameObjects.Image;
	scene: Phaser.Scene;
	name: string;
	isSelected: boolean = false;

	constructor(
		scene: Phaser.Scene,
		count: number,
		texture: string,
		frame: number,
		name: string
	) {
		const image = scene.add
			.image(
				scene.cameras.main.x + auraLeftPadding + count * itemSize,
				scene.cameras.main.y + itemSize + topPadding + auraTopPadding,
				texture,
				frame
			)
			.setDepth(config.mapIconDepth)
			.setOrigin(1);
		this.image = image;
		this.name = name;
		this.scene = scene;
	}

	update() {
		if (!this.isSelected) {
			this.image.setAlpha(0.5);
			return;
		}
		this.image.clearAlpha();
	}

	destroy() {
		this.image.destroy();
	}
}

export class AuraSelect extends Scene {
	auras: Aura[] = [];
	selectedAura: number = 0;
	auraDescription: Phaser.GameObjects.BitmapText | undefined;
	auraName: Phaser.GameObjects.BitmapText | undefined;
	selector: Phaser.GameObjects.Image;

	constructor() {
		super("AuraSelect");
	}

	create() {
		this.add
			.nineslice(
				this.cameras.main.x,
				this.cameras.main.y,
				"panel4",
				0,
				this.cameras.main.width,
				this.cameras.main.height,
				8,
				8,
				8,
				8
			)
			.setOrigin(0)
			.setAlpha(0.9);

		this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				this.cameras.main.y + 10,
				"RetroGamingWhiteSmall",
				"Aura Cards",
				12
			)
			.setDepth(config.mapDepth)
			.setOrigin(0);

		this.createInputs();
		this.createAuras();

		this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				this.cameras.main.y + this.cameras.main.height - 24,
				"RetroGamingWhiteSmall",
				`Press ${getButtonNames(this).auras} to close`,
				12
			)
			.setDepth(config.mapDepth)
			.setMaxWidth(this.cameras.main.width - itemSize / 2)
			.setOrigin(0);
	}

	createAuras() {
		this.auras.forEach((aura) => {
			aura.destroy();
		});
		this.auras = [];

		const auras = getFoundAuras(this.registry);
		if (auras.length < 1) {
			this.add
				.bitmapText(
					this.cameras.main.x + this.cameras.main.width / 2,
					this.cameras.main.y + this.cameras.main.height / 2,
					"RetroGamingWhiteSmall",
					"No aura cards found yet.",
					12
				)
				.setDepth(config.mapDepth)
				.setOrigin(0.5);
			return;
		}

		this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				this.cameras.main.y + 25,
				"RetroGamingWhiteSmall",
				`Select up to ${config.maxActiveAuras} aura cards to be active`,
				12
			)
			.setDepth(config.mapDepth)
			.setMaxWidth(this.cameras.main.width - itemSize / 2)
			.setOrigin(0);

		getFoundAuras(this.registry).forEach((aura) => {
			const icon = getIconForCard(aura);
			const auraObject = new Aura(
				this,
				this.auras.length,
				icon.texture,
				icon.frame,
				aura
			);
			if (isAuraActive(this.registry, aura)) {
				auraObject.isSelected = true;
			}
			this.auras.push(auraObject);
		});

		this.selectedAura = 0;
		this.selector?.destroy();
		this.selector = this.add
			.image(
				this.cameras.main.x +
					selectorLeftPadding +
					this.selectedAura * itemSize,
				this.cameras.main.y +
					selectorTopPadding +
					itemSize +
					topPadding +
					auraTopPadding,
				"icons1",
				29
			)
			.setOrigin(0)
			.setRotation(Phaser.Math.DegToRad(-90));

		this.drawAuraInfo();
	}

	drawAuraInfo() {
		const activeAura = this.auras[this.selectedAura]?.name;
		this.auraName?.destroy();
		this.auraDescription?.destroy();
		if (!activeAura) {
			return;
		}

		const infoY =
			this.cameras.main.y + topPadding + auraTopPadding + itemSize + 20;

		this.auraName = this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				infoY,
				"RetroGamingWhiteSmall",
				getCardNameForPower(activeAura as Auras),
				12
			)
			.setDepth(config.mapDepth)
			.setOrigin(0);

		this.auraDescription = this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				infoY + 16,
				"RetroGamingWhiteSmall",
				getAuraDescription(activeAura as Auras),
				12
			)
			.setDepth(config.mapDepth)
			.setMaxWidth(this.cameras.main.width - itemSize)
			.setOrigin(0);
	}

	drawAuraSelector() {
		if (this.selectedAura < 0) {
			this.selectedAura = 0;
		}
		if (this.selectedAura > this.auras.length - 1) {
			this.selectedAura = this.auras.length - 1;
		}
		this.selector.setPosition(
			this.cameras.main.x +
				selectorLeftPadding +
				this.selectedAura * itemSize,
			this.selector.y
		);
		this.drawAuraInfo();
	}

	toggleAura() {
		if (!this.auras[this.selectedAura]) {
			return;
		}
		const isActive = this.auras[this.selectedAura].isSelected;
		if (
			!isActive &&
			getActiveAuras(this.registry).length < config.maxActiveAuras
		) {
			this.auras[this.selectedAura].isSelected = true;
			activateAura(
				this.registry,
				this.auras[this.selectedAura].name as Auras
			);
			return;
		}
		this.auras[this.selectedAura].isSelected = false;
		deactivateAura(
			this.registry,
			this.auras[this.selectedAura].name as Auras
		);
	}

	closeScreen() {
		this.scene.stop();
		this.scene.resume("Game");
	}

	createInputs() {
		if (!this.input.keyboard) {
			throw new Error("No keyboard controls could be found");
		}

		this.input.gamepad?.on("down", (_: any, button: { index: number }) => {
			if (this.input.gamepad?.pad1?.A) {
				this.toggleAura();
			}
			if (this.input.gamepad?.pad1?.left) {
				this.selectedAura -= 1;
				this.drawAuraSelector();
			}
			if (this.input.gamepad?.pad1?.right) {
				this.selectedAura += 1;
				this.drawAuraSelector();
			}
			if (button.index === 8) {
				this.closeScreen();
			}
		});

		this.input.keyboard.on("keydown-SPACE", () => {
			this.toggleAura();
		});
		this.input.keyboard.on("keydown-LEFT", () => {
			this.selectedAura -= 1;
			this.drawAuraSelector();
		});
		this.input.keyboard.on("keydown-RIGHT", () => {
			this.selectedAura += 1;
			this.drawAuraSelector();
		});
		this.input.keyboard.on("keydown-I", () => {
			this.closeScreen();
		});
		this.input.keyboard.on("keydown-ESC", () => {
			this.closeScreen();
		});
		this.input.keyboard.on("keydown-TAB", () => {
			this.closeScreen();
		});
		this.input.keyboard.on("keydown-M", () => {
			this.closeScreen();
		});
	}

	update() {
		this.auras.forEach((aura) => aura.update());
	}
}
