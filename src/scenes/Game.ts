import { Scene } from "phaser";
import { soundKeys, musicKeys } from "../lib/sound";
import { config } from "../lib/config";
import { MainEvents } from "../lib/MainEvents";
import { Sensor } from "../lib/Sensor";
import { EnemyManager } from "../lib/EnemyManager";
import { ProgressWheel } from "../lib/ProgressWheel";
import { Platform } from "../lib/Platform";
import { BaseMonster } from "../monsters/BaseMonster";
import {
	TiledObjectProperty,
	Auras,
	Powers,
	Events,
	DataKeys,
	SpriteUp,
	SpriteRight,
	SpriteDown,
	SpriteLeft,
	SpriteDirection,
	isDynamicSprite,
	isTilemapTile,
	getObjectId,
	getRoomForPoint,
	hideAllRoomsExcept,
	getDoorDestinationCoordinates,
	getItemTouchingPlayer,
	getItemsInRoom,
	getTilesInRoom,
	getRooms,
	createVelocityForDirection,
	isPointInRoom,
	invertSpriteDirection,
	isSpriteDirection,
	hasId,
	createSpritesFromObjectLayer,
	loadSavedData,
	loadSavedRegistry,
	SaveData,
	isEnemy,
	isTileWithPropertiesObject,
	getRegionFromRoomName,
	getRegionName,
	Region,
	Sound,
	isPointInRegion,
	hasXandY,
	getButtonNames,
	vibrate,
	auraOrder,
	isAuraActive,
	getAuraDescription,
	getSpriteFeetPosition,
	getCardNameForPower,
	getActiveAuras,
	getMaxActiveAuras,
	activateAura,
	knockBack,
	addVisitedRoom,
	saveGameKey,
	getDataFromRegistry,
	saveDataToRegistry,
	savePlayerPositionToRegistry,
	getPlayerCoordinates,
	getSavedDataPlayerPosition,
	isSpriteInsideSolidTile,
	createShadowSprite,
	isSprite,
	MapMetaKeys,
	getPropertiesFromPoint,
	isPlayerInMetaArea,
	getDoorsInRoom,
	areMonstersInRoom,
	LockableDoorSpriteIndices,
	doesTileBlockFire,
	makeFireExplosion,
	addFoundAura,
	addFoundPower,
	getLanternRespawnPosition,
	isRectangle,
} from "../lib/shared";
import { MonsterCreator } from "../lib/MonsterCreator";
import {
	PhysicsSpriteComponent,
	TilemapLayer,
	MovingPlatform,
	SpriteComponent,
	MapComponent,
	ItemComponent,
	DashingComponent,
	InvinciblePlayerEffect,
	PowerInUse,
	DebugMode,
	getMap,
	setActiveRoom,
	getActiveRoom,
	getPlayerOrThrow,
	getPhysicsSpriteOrThrow,
	getSpriteOrThrow,
	componentManager,
} from "../lib/components";

export class Game extends Scene {
	debugGraphic: Phaser.GameObjects.Graphics | undefined;
	layerDebugGraphic: Phaser.GameObjects.Graphics | undefined;
	healEffect: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | undefined;
	#healProgressCircle: ProgressWheel;
	statusIcon: Phaser.GameObjects.Sprite | undefined;
	statusBounce: Phaser.Tweens.Tween | undefined;
	enemyManager: EnemyManager;
	monsterCreator: MonsterCreator;
	enemyCollider: Phaser.Physics.Arcade.Collider;
	maskGraphics: Phaser.GameObjects.Graphics;
	darkness: Phaser.GameObjects.Graphics;
	mask: Phaser.Display.Masks.GeometryMask;
	plantCardSegments: Phaser.GameObjects.Image[] = [];
	#playerSensor: Sensor;

	backgroundMusic: Sound | undefined;
	attackSound: Sound;
	destroySound: Sound;
	hitSound: Sound;
	walkSound: Sound;
	saveSound: Sound;
	healSound: Sound;
	windSound: Sound;
	iceSound: Sound;
	holyLoopSound: Sound;
	appearSound: Sound;
	rockDestroySound: Sound;
	freezeSound: Sound;
	plantSound: Sound;

	isGameOver: boolean = false;
	isRoomDark: boolean = false;
	hasPlayerMovedSinceAppearing: boolean = false;
	lastAttackedAt: number = 0;
	lastPowerAt: number = 0;
	lastDialogData: { heading: string; text?: string } | undefined;
	enteredRoomAt: number = 0;
	heartCardTimer: Phaser.Time.TimerEvent | undefined;
	healTimer: Phaser.Time.TimerEvent | undefined;
	shieldTimer: Phaser.Time.TimerEvent | undefined;
	#shieldBubble: Phaser.GameObjects.Arc | undefined;
	#cayoteTimer: Phaser.Time.TimerEvent | undefined;
	#featherFloatEmitter:
		| Phaser.GameObjects.Particles.ParticleEmitter
		| undefined;
	cachedTilesInRoom: Phaser.Tilemaps.Tile[] | undefined;
	#lastPlayerPosition: Phaser.Math.Vector2 | undefined;

	keyLeft: Phaser.Input.Keyboard.Key;
	keyDown: Phaser.Input.Keyboard.Key;
	keyRight: Phaser.Input.Keyboard.Key;
	keyUp: Phaser.Input.Keyboard.Key;

	keyA: Phaser.Input.Keyboard.Key;
	keyS: Phaser.Input.Keyboard.Key;
	keyD: Phaser.Input.Keyboard.Key;
	keyW: Phaser.Input.Keyboard.Key;

	keyR: Phaser.Input.Keyboard.Key;
	keyP: Phaser.Input.Keyboard.Key;

	landLayer: Phaser.Tilemaps.TilemapLayer;
	aboveLayer: Phaser.Tilemaps.TilemapLayer;
	stuffLayer: Phaser.Tilemaps.TilemapLayer;
	createdFinalDoors: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] = [];
	createdDoors: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] = [];
	createdSavePoints: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] = [];
	createdTiles: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] = [];
	createdMovingPlatforms: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] =
		[];
	spawnPoints: Phaser.Types.Tilemaps.TiledObject[] = [];

	constructor() {
		super("Game");
	}

	create(saveData: SaveData | undefined) {
		componentManager.clear();
		this.hasPlayerMovedSinceAppearing = false;
		this.lastAttackedAt = 0;
		this.lastPowerAt = 0;
		this.enteredRoomAt = 0;
		this.isGameOver = false;
		this.shieldTimer = undefined;
		this.#shieldBubble = undefined;
		this.#cayoteTimer = undefined;
		this.#featherFloatEmitter = undefined;

		this.cameras.main.fadeIn(config.sceneStartFadeTime);
		this.#setUpTileMap();
		this.#setUpDungeonSprites();
		this.#setUpVisibilityMask();

		const playerCoordinates = this.#getInitialPlayerCoordinates(saveData);
		this.#createPlayerAt(playerCoordinates.x, playerCoordinates.y);
		this.#saveLastPlayerPosition();

		this.enemyManager = new EnemyManager(this);
		this.monsterCreator = new MonsterCreator(
			this,
			this.enemyManager,
			this.saveGame.bind(this)
		);

		this.#setUpLanterns();
		this.#setUpLayers();
		this.#setUpTerrainCollisions();
		this.#createDoors();
		this.#createFinalDoors();
		this.#createAppearingTiles();
		this.#createItems();
		this.#createSavePoints();
		this.#restoreSwitches();
		this.#setUpEnemyEvents();
		this.#setUpPlayerConditions();
		this.#setUpLightAndDarkness();
		this.#setUpEnemyCollider();
		this.#setUpSwordAndPowerCollisions();
		this.#createInputs();
		this.#setUpCamera();
		this.#createMovingPlatforms();
		this.#hideAllTransientTiles();
		this.#hideHiddenItems();
		this.#createHitPoints();
		this.#createOverlay();
		this.#recordSecretRoomsTotal();
	}

	#isPlayerOnPlatform(): boolean {
		if (this.isPlayerFalling()) {
			return false;
		}
		return Array.from(MovingPlatform.values()).some((platform) =>
			platform.isPlayerOnPlatform()
		);
	}

	#handlePowerCollideTile(
		tile:
			| Phaser.Tilemaps.Tile
			| Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): void {
		if (
			isTilemapTile(tile) &&
			this.isPlayerUsingPower() &&
			this.getActivePower() === "IceCard"
		) {
			this.freezeWaterTile(tile);
		}
		if (this.isPlayerUsingPower() && this.getActivePower() === "FireCard") {
			if (doesTileBlockFire(tile)) {
				this.#endPowerUse();
			}
		}
	}

	#setUpVisibilityMask() {
		this.maskGraphics = this.add.graphics();
		this.maskGraphics.setDepth(config.maskDepth);
		this.mask = this.maskGraphics.createGeometryMask();
		this.darkness = this.add.graphics();
		this.darkness.setDepth(config.darknessDepth);
	}

	getMaskableObjects(): Array<
		| Phaser.Tilemaps.TilemapLayer
		| Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
		| Phaser.Physics.Arcade.Sprite
		| Phaser.GameObjects.Sprite
	> {
		return [
			this.landLayer,
			this.stuffLayer,
			...this.createdDoors,
			...this.createdTiles,
			...this.createdMovingPlatforms,
			...this.createdFinalDoors,
			...ItemComponent.values(),
			...this.enemyManager.enemies.getChildren().filter(isSprite),
		];
	}

	enableDarkRoom() {
		this.isRoomDark = true;
		this.getMaskableObjects().forEach((obj) => {
			obj.setMask(this.mask);
		});
	}

	disableDarkRoom() {
		this.isRoomDark = false;
		this.getMaskableObjects().forEach((obj) => {
			obj.clearMask();
		});
	}

	#updateVisibilityMask() {
		this.darkness.clear();
		this.maskGraphics.clear();

		const player = getPlayerOrThrow();
		const areas = getMap().filterObjects(
			"MetaObjects",
			(obj) => obj.name === MapMetaKeys.SpotlightAreaName
		);
		const nearbyTarget = areas?.find((area) => {
			if (area.x === undefined || area.y === undefined) {
				return false;
			}
			const distance = Phaser.Math.Distance.BetweenPoints(
				{ x: area.x, y: area.y },
				player.body.center
			);
			const spotlightTargetDistance = 200;
			if (distance < spotlightTargetDistance) {
				return true;
			}
			return false;
		});
		if (nearbyTarget?.x && nearbyTarget?.y) {
			const distance = Phaser.Math.Distance.BetweenPoints(
				{ x: nearbyTarget.x, y: nearbyTarget.y },
				player.body.center
			);
			const maxDistance = 200;
			const minDistance = 2;
			const distanceBasedAlpha = Phaser.Math.Clamp(
				(maxDistance - distance) / (maxDistance - minDistance),
				0,
				// This is just to highlight a target so we don't want it to get too dark.
				0.5
			);
			this.#drawSpotlight(
				{ x: nearbyTarget.x, y: nearbyTarget.y },
				config.targetSpotlightRadius,
				distanceBasedAlpha
			);
			return;
		}

		if (this.isRoomDark) {
			this.#drawSpotlight(
				player.body.center,
				config.darkRoomSpotlightRadius,
				0
			);
		}
	}

	#drawSpotlight(
		target: { x: number; y: number },
		radius: number,
		darknessIntensity: number
	) {
		this.maskGraphics.fillCircle(target.x, target.y, radius);

		const room = getActiveRoom();
		if (darknessIntensity && room?.x !== undefined && room.y !== undefined) {
			this.darkness.fillStyle(0x000000, darknessIntensity);
			this.darkness.fillRect(room.x, room.y, 800, 600);
			this.mask.setInvertAlpha(true);
			this.darkness.setMask(this.mask);
		} else {
			this.mask.setInvertAlpha(false);
		}
	}

	restartStatusBounce() {
		this.statusBounce?.destroy();
		if (!this.statusIcon) {
			return;
		}
		this.statusBounce = this.tweens.add({
			targets: this.statusIcon,
			y: "+=6",
			ease: "Exponential.InOut",
			yoyo: true,
			repeat: -1,
			duration: 400,
		});
	}

	#makePlayerFall(tileBounds: Phaser.Geom.Rectangle): void {
		const player = getPlayerOrThrow();
		if (player.data.get(DataKeys.IsFalling)) {
			return;
		}
		player.data.set(DataKeys.IsFalling, true);
		player.body.stop();

		// Move the player to the center of the hole tile so it looks like they are
		// falling into the hole.
		const tileCenter = Phaser.Geom.Rectangle.GetCenter(tileBounds);
		player.setPosition(tileCenter.x, tileCenter.y);

		// Make a falling animation.
		this.tweens.add({
			targets: player,
			scale: 0,
			duration: 1000,
			onComplete: () => {
				if (!this.#lastPlayerPosition) {
					throw new Error("No last player position");
				}
				player.setPosition(
					this.#lastPlayerPosition.x,
					this.#lastPlayerPosition.y
				);
				player.scale = 1;
				player.data.set(DataKeys.IsFalling, false);
				// The player comes back at the edge of the hole, which might be right
				// where a monster is (or that knocked them in), so give them a moment
				// to get away.
				InvinciblePlayerEffect.set("respawning", true);
				this.time.delayedCall(config.postFallInvincibilityTime, () => {
					InvinciblePlayerEffect.set("respawning", false);
				});
			},
		});
	}

	makePlayerConfused(duration: number = config.playerConfusedTime) {
		if (this.isPlayerConfused()) {
			return;
		}
		this.setPlayerConfused(true);
		this.statusIcon?.destroy();
		const player = getPlayerOrThrow();
		const statusIcon = this.add.sprite(
			player.body.center.x + 1,
			player.body.center.y - 1,
			"status-icons",
			3
		);
		this.statusIcon = statusIcon;
		this.statusIcon.setDepth(config.effectDepth);
		this.updateStatusIcon();
		this.time.addEvent({
			repeat: 0,
			delay: duration,
			callback: () => {
				this.setPlayerConfused(false);
				this.statusBounce?.destroy();
				this.statusIcon?.destroy();
			},
		});
	}

	#recordSecretRoomsTotal() {
		const secretRoomsCount = getRooms(getMap()).filter((room) =>
			room.name.includes("Secret")
		).length;
		saveDataToRegistry(this.registry, "SecretRoomsTotal", secretRoomsCount);
	}

	playMusicForRegion(region: Region) {
		this.backgroundMusic?.stop();
		this.backgroundMusic = this.getMusicForRegion(region);
		this.backgroundMusic?.play();
	}

	getMusicForRegion(region: Region) {
		switch (region) {
			case "MK":
				return this.sound.add(musicKeys.mountainKingdom, {
					loop: true,
					volume: 0.5,
				});
			case "IK":
				return this.sound.add(musicKeys.iceKingdom, {
					loop: true,
					volume: 0.9,
				});
			case "FK":
				return this.sound.add(musicKeys.fireKingdom, {
					loop: true,
					volume: 0.8,
				});
			case "SK":
				return this.sound.add(musicKeys.spiritKingdom, {
					loop: true,
					volume: 0.7,
				});
			case "PK":
				return this.sound.add(musicKeys.plantKingdom, {
					loop: true,
					volume: 0.6,
				});
			case "CK":
				return this.sound.add(musicKeys.cloudKingdom, {
					loop: true,
					volume: 0.7,
				});
			case "FB":
				return this.sound.add(musicKeys.finalBoss, {
					loop: true,
					volume: 0.7,
				});
		}
	}

	showNotice(text: string, hideAfter: number) {
		this.scene.launch("Dialog", {
			heading: text,
			hideAfter,
		});
	}

	showDialog(obj: { heading: string; text?: string }) {
		if (this.lastDialogData?.heading === obj.heading) {
			return;
		}
		this.lastDialogData = obj;
		this.scene.launch("Dialog", {
			heading: obj.heading,
			text: obj.text,
		});
	}

	checkFinalDoor() {
		if (this.isPlayerStunned()) {
			return;
		}
		if (this.getKeyCount() < 6) {
			this.showDialog({
				heading: "Golden door",
				text: `The survivors of the kingdoms are trapped behind this door but it requires six keys to open. You have ${this.getKeyCount()} keys.`,
			});
			return;
		}

		this.sound.stopAll();
		const destinationTile = getMap().findObject(
			"FinalDoor",
			(obj: unknown) => getObjectId(obj) === config.finalBossDoorInside
		);
		if (!destinationTile) {
			throw new Error("Hit door without destination tile");
		}
		const destinationDirection = SpriteDown;
		const [destinationX, destinationY] = getDoorDestinationCoordinates(
			destinationTile,
			destinationDirection
		);
		const fadeTime = config.roomTransitionFadeTime;
		this.setPlayerStunned(true);
		this.setPlayerHiddenInvincible(true);
		this.cameras.main.fadeOut(
			fadeTime,
			0,
			0,
			0,
			(_: unknown, progress: number) => {
				if (progress === 1) {
					this.respawnRegion(getRegionFromRoomName("FB"));
					this.#movePlayerToPoint(destinationX, destinationY);
					this.playMusicForRegion(getRegionFromRoomName("FB"));
					this.setPlayerHiddenInvincible(false);
					this.setPlayerStunned(false);
					this.cameras.main.fadeIn(fadeTime);
				}
			}
		);
	}

	#createInputs() {
		if (!this.input.keyboard) {
			throw new Error("No keyboard controls could be found");
		}

		this.keyLeft = this.input.keyboard.addKey(
			Phaser.Input.Keyboard.KeyCodes.LEFT
		);
		this.keyDown = this.input.keyboard.addKey(
			Phaser.Input.Keyboard.KeyCodes.DOWN
		);
		this.keyRight = this.input.keyboard.addKey(
			Phaser.Input.Keyboard.KeyCodes.RIGHT
		);
		this.keyUp = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.UP);

		this.keyA = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.A);
		this.keyS = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.S);
		this.keyD = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.D);
		this.keyW = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.W);

		this.keyR = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.R);
		this.keyP = this.input.keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.P);

		this.setUpControls();
		this.setUpDebugMode();
	}

	#startHealTimer(): void {
		if (this.healTimer) {
			return;
		}
		if (!this.#canPlayerHeal()) {
			return;
		}

		const isPotionCardActive = isAuraActive(this.registry, "PotionCard");
		const delay = isPotionCardActive
			? config.potionCardTimeDelay
			: config.healTimeDelay;
		this.healTimer = this.time.addEvent({
			repeat: -1,
			delay,
			callback: () => {
				this.usePotion();
			},
		});
		const player = getPlayerOrThrow();
		this.#healProgressCircle?.destroy();
		this.#healProgressCircle = new ProgressWheel(
			this,
			player.body.center.x,
			// offset slightly to center on the sprite
			player.body.center.y - 2,
			player.body.height + 8
		);
		this.#healProgressCircle.setDepth(config.healEffectDepth);
		this.#healProgressCircle.setColor(0xed2dd9);
	}

	#stopHealTimer(): void {
		if (!this.healTimer) {
			return;
		}
		this.healTimer.remove();
		this.healTimer = undefined;
	}

	setUpControls() {
		if (!this.input.keyboard) {
			throw new Error("No keyboard controls could be found");
		}
		this.input.keyboard.on("keydown-SPACE", () => {
			// Attack
			if (this.canPlayerAttack()) {
				this.activateAttack();
			}
		});
		this.input.keyboard.on("keydown-SHIFT", () => {
			// Power
			if (this.canPlayerUsePower()) {
				this.activatePower();
			}
		});
		this.keyP.on("down", () => {
			this.#startHealTimer();
		});
		this.keyR.on("down", () => {
			this.#startHealTimer();
		});

		this.input.gamepad?.on("down", () => {
			if (this.input.gamepad?.pad1?.A) {
				if (this.canPlayerAttack()) {
					this.activateAttack();
				}
			}
			if (this.input.gamepad?.pad1?.X) {
				if (this.canPlayerUsePower()) {
					this.activatePower();
				}
			}
			if (this.input.gamepad?.pad1?.Y) {
				this.#startHealTimer();
			}
		});
	}

	setUpDebugMode() {
		if (!this.input.keyboard) {
			throw new Error("No keyboard controls could be found");
		}
		const cheatCode = "lostcard";
		let successfulCheatCode = "";
		let isDebugModeActive = false;
		this.input.keyboard.on("keydown", (data: { key: string }) => {
			if (cheatCode.startsWith(successfulCheatCode + data.key)) {
				successfulCheatCode = successfulCheatCode + data.key;
				if (cheatCode === successfulCheatCode) {
					this.appearSound.play();
					this.showNotice("Debug mode: press 1 for menu", 1500);
					isDebugModeActive = true;
				}
			} else {
				successfulCheatCode = "";
			}
		});

		this.input.keyboard.on("keydown-ONE", () => {
			if (!isDebugModeActive) {
				return;
			}
			this.scene.pause("Game");
			this.scene.pause("Overlay");
			this.scene.launch("Debug");
		});

		this.input.keyboard.on("keydown-TWO", () => {
			if (!isDebugModeActive) {
				return;
			}
			this.debugToggleInvincible();
		});

		this.input.keyboard.on("keydown-THREE", () => {
			if (!isDebugModeActive) {
				return;
			}
			this.debugToggleDarkRoom();
		});
		this.input.keyboard.on("keydown-FOUR", () => {
			if (!isDebugModeActive) {
				return;
			}
			this.debugToggleHitboxes();
		});
	}

	isDebugHitboxesVisible(): boolean {
		return Boolean(this.debugGraphic);
	}

	debugToggleHitboxes() {
		if (this.debugGraphic) {
			DebugMode.delete("hitboxes");
			this.debugGraphic.destroy();
			this.debugGraphic = undefined;
			this.layerDebugGraphic?.destroy();
			this.layerDebugGraphic = undefined;
		} else {
			DebugMode.set("hitboxes", true);
			this.debugGraphic = this.physics.world.createDebugGraphic();
			this.layerDebugGraphic = this.add.graphics();
			this.landLayer.renderDebug(this.layerDebugGraphic, {
				tileColor: null,
				collidingTileColor: new Phaser.Display.Color(243, 134, 48, 200),
				faceColor: new Phaser.Display.Color(40, 39, 37, 255),
			});
		}
	}

	isDebugInvincible(): boolean {
		return Boolean(InvinciblePlayerEffect.get("cheat"));
	}

	debugToggleInvincible() {
		InvinciblePlayerEffect.set("cheat", !this.isDebugInvincible());
		this.showNotice(
			`Invincible: ${this.isDebugInvincible() ? "on" : "off"}`,
			1000
		);
	}

	debugToggleDarkRoom() {
		if (this.isRoomDark) {
			this.disableDarkRoom();
		} else {
			this.enableDarkRoom();
		}
	}

	debugRestoreHitPoints() {
		if (this.getPlayerHitPoints() <= 0) {
			return;
		}
		this.restorePlayerHitPoints();
	}

	debugGainHeart() {
		// Gain two heart pieces to equal a heart
		this.#pickUpHeartPiece();
		this.#pickUpHeartPiece();
	}

	debugGainPotionBottle() {
		this.#gainPotionBottle();
	}

	debugGainAllPowers() {
		this.equipSword();
		this.equipPower("WindCard");
		this.equipPower("IceCard");
		this.equipPower("PlantCard");
		this.equipPower("FireCard");
		this.equipPower("SpiritCard");
		this.equipPower("CloudCard");
	}

	debugGainAllKeys() {
		this.setKeyCount(6);
	}

	debugGainAllAuras() {
		this.equipSword();
		auraOrder.forEach((card) => {
			this.equipAura(card);
		});
	}

	debugPrintSaveData() {
		this.showNotice("Printed save data", 1500);
		const saveData = loadSavedData();
		console.log(JSON.stringify(saveData));
	}

	usePotion() {
		if (this.getPlayerHitPoints() <= 0) {
			return;
		}
		const potionCount = this.getPotionCount();
		if (potionCount === 0) {
			return;
		}
		const totalHitPoints = this.getPlayerTotalHitPoints();
		if (this.getPlayerHitPoints() === totalHitPoints) {
			return;
		}

		this.healSound.play();
		if (this.healEffect) {
			this.healEffect.destroy();
		}
		const player = getPlayerOrThrow();
		const healEffect = this.add.sprite(
			player.body.center.x + 1,
			player.body.center.y - 1,
			"icons3",
			2
		);
		this.physics.add.existing(healEffect);
		if (!isDynamicSprite(healEffect)) {
			throw new Error("Heal effect is not a sprite");
		}
		this.healEffect = healEffect;
		this.healEffect.setDepth(config.effectDepth);
		this.healEffect.setAlpha(0.5);
		this.healEffect.setScale(0.2);

		this.tweens.add({
			targets: this.healEffect,
			scale: 2,
			duration: 500,
			onComplete: () => {
				this.healEffect?.destroy();
			},
		});

		this.setPotionCount(potionCount - 1);
		this.restorePlayerHitPoints(1);
	}

	freezeWaterTile(tile: Phaser.Tilemaps.Tile) {
		if (!isTileWithPropertiesObject(tile) || !tile.properties.isWater) {
			return;
		}
		this.freezeSound.play();
		const iceTileFrame = 284;
		getMap().removeTile(tile, iceTileFrame);
		tile.properties.isIce = true;
		this.time.addEvent({
			delay: config.iceMeltTime,
			callback: () => this.meltFrozenTile(tile),
		});
	}

	meltFrozenTile(tile: Phaser.Tilemaps.Tile) {
		if (!isTileWithPropertiesObject(tile) || !tile.properties.isWater) {
			return;
		}
		const player = getPlayerOrThrow();
		if (this.physics.overlapTiles(player, [tile])) {
			// Do not melt the tile we stand on.
			this.time.addEvent({
				delay: config.iceMeltTime,
				callback: () => this.meltFrozenTile(tile),
			});
			return;
		}

		getMap().removeTile(tile);
		getMap().putTileAt(tile, tile.x, tile.y, true, tile.layer.name);
		const activeRoom = getActiveRoom();
		if (activeRoom && !isPointInRoom(tile.x, tile.y, activeRoom)) {
			hideAllRoomsExcept(
				getMap(),
				this.enemyManager.enemies,
				[
					...ItemComponent.values(),
					...this.createdTiles,
					...this.createdMovingPlatforms,
					...this.createdDoors,
					...this.createdFinalDoors,
					...this.createdSavePoints,
				],
				activeRoom,
				this.spawnPoints
			);
		}
		this.landLayer.setCollisionByProperty({ collides: true });
	}

	turnOffAllLanterns() {
		this.createdSavePoints.forEach((savePoint) => {
			savePoint.setTexture("dungeon_tiles_sprites", 1322);
		});
	}

	#renderSwordSwipeEffect(): void {
		this.anims.create({
			key: "sword-extra-swipe",
			frames: this.anims.generateFrameNumbers("slash-effect"),
			frameRate: 48,
			showOnStart: true,
			hideOnComplete: true,
		});
		const sword = getPhysicsSpriteOrThrow("sword");
		const effect = this.add.sprite(
			sword.body.center.x,
			sword.body.center.y,
			"slash-effect",
			0
		);
		effect.setSize(config.rangeCardHitBoxWidth, config.rangeCardHitBoxHeight);
		if (this.#getPlayerDirection() === SpriteRight) {
			effect.setFlipX(true);
		}
		if (this.#getPlayerDirection() === SpriteLeft) {
			effect.setFlipY(true);
		}
		if (this.#getPlayerDirection() === SpriteUp) {
			effect.setFlipX(true);
		}
		this.physics.add.existing(effect);
		if (!isDynamicSprite(effect)) {
			throw new Error("Slash effect is broken");
		}
		effect.setDepth(config.effectDepth);
		effect.anims.play("sword-extra-swipe", true);
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect?.destroy();
		});
	}

	activateAttack() {
		const player = getPlayerOrThrow();
		player.body.setVelocity(0);
		const sword = getPhysicsSpriteOrThrow("sword");
		sword.data.set(DataKeys.SwordAttackActive, true);
		this.#updateSwordHitBox();

		sword.setRotation(Phaser.Math.DegToRad(0));

		// If the animation hasn't started, start it.
		// Do not move the player hitbox when attacking; since it changes size it
		// causes accidental hits as it wiggles around. Instead we use a separate
		// sprite for the attack animation and leave the player and its hitbox
		// alone.
		const attackSprite = getSpriteOrThrow("attack");
		attackSprite.setVisible(true);
		attackSprite.setPosition(player.body.center.x, player.body.center.y);
		player.setVisible(false);
		const isRangeCardActive = isAuraActive(this.registry, "RangeCard");
		switch (this.#getPlayerDirection()) {
			case SpriteUp:
				attackSprite.play("up-attack", true);
				if (isRangeCardActive) {
					this.#renderSwordSwipeEffect();
				}
				break;
			case SpriteRight:
				attackSprite.play("right-attack", true);
				if (isRangeCardActive) {
					this.#renderSwordSwipeEffect();
				}
				break;
			case SpriteDown:
				attackSprite.play("down-attack", true);
				if (isRangeCardActive) {
					this.#renderSwordSwipeEffect();
				}
				break;
			case SpriteLeft:
				attackSprite.play("left-attack", true);
				if (isRangeCardActive) {
					this.#renderSwordSwipeEffect();
				}
				break;
		}

		this.attackSound.play();

		attackSprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			sword.data.set(DataKeys.SwordAttackActive, false);
			attackSprite.setVisible(false);
			player.setVisible(true);
			this.lastAttackedAt = this.time.now;
		});
	}

	activatePower() {
		const activePower = this.getActivePower();
		if (!activePower) {
			return;
		}
		const player = getPlayerOrThrow();
		player.body.setVelocity(0);
		player.anims.stop();
		this.setPlayerIdleFrame();
		this.#updateSwordHitBox();
		PowerInUse.set(activePower, true);
		this.playPowerAnimation();
		this.playPowerSound();
	}

	loadLastSave() {
		const saveData = loadSavedData();
		if (!saveData) {
			return;
		}
		this.scene.stop();
		this.scene.get("Overlay")?.scene.stop();
		loadSavedRegistry(this.registry, saveData);
		this.scene.restart(saveData);
	}

	saveGame() {
		if (this.getPlayerHitPoints() === 0) {
			return;
		}
		localStorage.setItem(saveGameKey, JSON.stringify(this.getSaveData()));
		MainEvents.emit(Events.GameSaved);
	}

	getSaveData() {
		return this.registry.getAll();
	}

	getTilesetKeyByName(name: string): string | undefined {
		switch (name) {
			case "grass-bit":
				return "grass-bit";
			case "npcs":
				return "npcs";
			case "Icons":
				return "icons4";
			case "Cards":
				return "cards";
		}
	}

	#createSavePoints() {
		this.createdSavePoints = createSpritesFromObjectLayer(
			getMap(),
			"SavePoints",
			{
				getTilesetKeyByName: this.getTilesetKeyByName.bind(this),
			}
		).map((item) => {
			item.body.pushable = false;
			return item;
		});

		const player = getPlayerOrThrow();
		let isSaving = false;
		this.physics.add.collider(
			player,
			this.createdSavePoints,
			(_, savePoint) => {
				if (!isDynamicSprite(savePoint)) {
					return;
				}
				if (isSaving) {
					return;
				}
				const lastSaved = savePoint.data.get("savedAt");
				if (lastSaved && this.time.now - lastSaved < config.saveCooldown) {
					return;
				}

				isSaving = true;
				savePoint.data.set("savedAt", this.time.now);
				this.turnOffAllLanterns();
				const effect = this.add.sprite(
					savePoint.x,
					savePoint.y,
					"light-lantern",
					0
				);
				effect.anims.play("light-lantern", true);
				savePoint.setTexture("dungeon_tiles_sprites", 1323);
				effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
					isSaving = false;
					effect.destroy();
				});
				this.saveSound.play();
				this.saveGame();
			}
		);
	}

	#createFinalDoors() {
		this.createdFinalDoors = createSpritesFromObjectLayer(
			getMap(),
			"FinalDoor",
			{
				getTilesetKeyByName: this.getTilesetKeyByName.bind(this),
			}
		).map((item) => {
			item.body.pushable = false;
			return item;
		});

		const player = getPlayerOrThrow();
		this.physics.add.collider(this.createdFinalDoors, player, () => {
			this.checkFinalDoor();
		});
	}

	#createDoors() {
		this.createdDoors = createSpritesFromObjectLayer(getMap(), "Doors", {
			getTilesetKeyByName: this.getTilesetKeyByName.bind(this),
			callback: this.recordObjectIdOnSprite.bind(this),
		}).map((item) => {
			item.body.pushable = false;
			return item;
		});

		// Enemies collide with doors but players can pass through them.
		this.physics.add.collider(this.createdDoors, this.enemyManager.enemies);
		const playerDoorHitbox = getPhysicsSpriteOrThrow("playerDoorHitbox");
		const player = getPhysicsSpriteOrThrow("player");
		this.physics.add.collider(this.createdDoors, player);
		this.physics.add.collider(this.createdDoors, playerDoorHitbox, (door) => {
			if (isDynamicSprite(door)) {
				this.handleCollideDoor(door);
			}
		});
	}

	#createMovingPlatforms() {
		this.createdMovingPlatforms = createSpritesFromObjectLayer(
			getMap(),
			"MovingPlatforms",
			{
				getTilesetKeyByName: this.getTilesetKeyByName.bind(this),
				filterCallback: (layerObject) => {
					const properties: undefined | TiledObjectProperty[] =
						layerObject.properties;
					return (
						properties?.some(
							(prop) =>
								prop.name === DataKeys.IsMovingPlatform && prop.value === true
						) ?? false
					);
				},
				callback: this.recordObjectIdOnSprite.bind(this),
			}
		);
		this.createdMovingPlatforms.forEach((tile) => {
			const destinationId = tile.data.get(DataKeys.PlatformDestination);
			if (!destinationId) {
				return;
			}
			const path = getMap().findObject("MovingPlatforms", (layerObject) => {
				if (!("polyline" in layerObject) || !("id" in layerObject)) {
					return false;
				}
				return layerObject.id === destinationId;
			});
			if (!path) {
				throw new Error("platform without destination");
			}

			const platform = new Platform(tile);

			path.polyline?.forEach((point) => {
				platform.addPoint(point);
			});

			const objectId = tile.data.get(DataKeys.ItemObjectId);
			if (!objectId) {
				throw new Error("platform without object ID");
			}

			MovingPlatform.set(objectId, platform);
			platform.startIfActiveRoom();
		});
	}

	#createAppearingTiles() {
		this.createdTiles = this.#createTransientSprites();
	}

	#createTransientSprites(
		filterCallback?: (layerObject: Phaser.Types.Tilemaps.TiledObject) => boolean
	): Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] {
		return createSpritesFromObjectLayer(getMap(), "Transients", {
			filterCallback,
			getTilesetKeyByName: this.getTilesetKeyByName.bind(this),
			callback: this.recordObjectIdOnSprite.bind(this),
		}).map((sprite) => {
			// Make the hitbox of each Transient slightly smaller than its image.
			// Keep the gap between adjacent Transients smaller than the player's
			// movement hitbox (see `playerHitBoxHeight`) or they can walk between
			// them.
			sprite.body.setSize(sprite.body.width * 0.875, sprite.body.height * 0.875);
			this.#setUpOneWayGate(sprite);
			return sprite;
		});
	}

	/**
	 * Bring back a transient tile (eg: a crate burned by the fire card) after a
	 * while so that areas blocked by it aren't opened permanently.
	 */
	#respawnTransientTileLater(objectId: number) {
		this.time.delayedCall(config.burnedTileRespawnTime, () => {
			const [tile] = this.#createTransientSprites(
				(layerObject) => layerObject.id === objectId
			);
			if (!tile) {
				return;
			}
			// Wait until the player isn't in the way.
			if (this.physics.overlap(getPlayerOrThrow(), tile)) {
				tile.destroy();
				this.time.delayedCall(1000, () =>
					this.#respawnTransientTileLater(objectId)
				);
				return;
			}
			// Hidden like every transient tile at the start; it will appear
			// (and get its collisions) through `updateAppearingTiles()`.
			tile.setVisible(false);
			tile.data.set("hidden", true);
			this.createdTiles.push(tile);
		});
	}

	#createItems() {
		ItemComponent.clear();
		createSpritesFromObjectLayer(getMap(), "Items", {
			filterCallback: this.shouldCreateLayerObject.bind(this),
			callback: this.recordObjectIdOnSprite.bind(this),
			getTilesetKeyByName: this.getTilesetKeyByName.bind(this),
		}).forEach((item) => {
			ItemComponent.set(item.data.get(DataKeys.ItemObjectId), item);
		});
	}

	shouldCreateLayerObject(
		layerObject: Phaser.Types.Tilemaps.TiledObject
	): boolean {
		if (!layerObject.id) {
			return true;
		}
		const itemsRemoved: Array<number> =
			getDataFromRegistry(this.registry, "itemsRemoved") ?? [];
		return !itemsRemoved.includes(layerObject.id);
	}

	recordObjectIdOnSprite(
		layerObject: Phaser.Types.Tilemaps.TiledObject,
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): void {
		sprite.data.set(DataKeys.ItemObjectId, layerObject.id);
	}

	createTileLayer(
		layerName: string,
		tileset: Phaser.Tilemaps.Tileset,
		depth: number
	): Phaser.Tilemaps.TilemapLayer {
		const layer = getMap().createLayer(layerName, tileset, 0, 0);
		if (!layer) {
			throw new Error(`Could not open tileset layers for '${layerName}'`);
		}
		layer.setDepth(depth);
		layer.setCollisionByProperty({ collides: true });
		TilemapLayer.set(layerName, layer);
		return layer;
	}

	#setUpLanterns(): void {
		MainEvents.on(Events.TeleportToLantern, (roomName: string) => {
			const point = getLanternRespawnPosition(getMap(), roomName);
			if (!point) {
				return;
			}
			this.respawnRegion(getRegionFromRoomName(roomName));
			MainEvents.emit(Events.LeavingRoom);
			this.#movePlayerToPoint(point.x, point.y);
			MainEvents.emit(Events.EnteredRoom);
			this.playMusicForRegion(getRegionFromRoomName(roomName));
		});
	}

	#setUpTileMap(): void {
		const map = this.make.tilemap({ key: "map" });
		MapComponent.set("map", map);
	}

	#setUpDungeonSprites(): void {
		const map = MapComponent.get("map");
		if (!map) {
			throw new Error("Cannot create layers without map");
		}
		const tilesetSprite = map.addTilesetImage(
			"Dungeon_Tiles_Sprites",
			"dungeon_tiles_sprites"
		);
		if (!tilesetSprite) {
			throw new Error("Could not make tileset");
		}
	}

	#setUpEnemyEvents(): void {
		MainEvents.on(
			Events.MonsterDying,
			(monster: { body: { center: { x: number; y: number } } }) => {
				if (
					this.getPotionTotalCount() === 0 ||
					this.getPotionCount() === this.getPotionTotalCount()
				) {
					return;
				}
				const randomNumber = Phaser.Math.Between(1, 100);
				if (randomNumber <= config.chanceToDropPotion) {
					this.addPotionVialAt(monster.body.center.x, monster.body.center.y);
				}
			}
		);
		MainEvents.on(
			Events.EnemyHitPlayer,
			(args: {
				source: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | undefined;
				damage: number;
			}) => {
				if (!args?.damage) {
					throw new Error("EnemyHitPlayer must have a damage amount");
				}
				this.enemyHitPlayer(args);
			}
		);
	}

	#setUpLayers(): void {
		const map = MapComponent.get("map");
		if (!map) {
			throw new Error("Cannot create layers without map");
		}
		const tilesetTile = map.addTilesetImage("Dungeon_Tiles", "dungeon_tiles");
		if (!tilesetTile) {
			throw new Error("Cannot create layers without tileset");
		}
		this.landLayer = this.createTileLayer(
			"Background",
			tilesetTile,
			config.backgroundDepth
		);
		this.aboveLayer = this.createTileLayer(
			"Above",
			tilesetTile,
			config.aboveLayerDepth
		);
		this.stuffLayer = this.createTileLayer(
			"Stuff",
			tilesetTile,
			config.backgroundDepth
		);
	}

	#setUpTerrainCollisions(): void {
		const player = getPlayerOrThrow();

		// Handle tiles that hurt the player
		this.physics.add.collider(
			this.landLayer,
			player,
			(_, tile) => {
				if (!isTileWithPropertiesObject(tile)) {
					return;
				}
				if (tile.properties.hurts) {
					this.enemyHitPlayer({ source: undefined, damage: 1 });
				}
				if (tile.properties.deadly) {
					this.enemyHitPlayer({ source: undefined, damage: 15 });
				}
			},
			(tile) => {
				if (
					isTileWithPropertiesObject(tile) &&
					(tile.properties.isWater || tile.properties.isLava) &&
					isAuraActive(this.registry, "FishCard")
				) {
					return false;
				}
				if (
					isTileWithPropertiesObject(tile) &&
					tile.properties.affectedBySpiritCard &&
					this.isPlayerUsingPower() &&
					this.getActivePower() === "SpiritCard"
				) {
					return false;
				}
				if (player.data.get(DataKeys.IsPlantCardGrappleActive)) {
					return false;
				}
				return true;
			}
		);

		this.physics.add.collider(
			this.landLayer,
			this.enemyManager.enemies,
			undefined,
			(enemy, tile) => {
				if (!isDynamicSprite(enemy)) {
					console.error(enemy);
					throw new Error("Non-sprite ran into something");
				}
				if (!isEnemy(enemy)) {
					throw new Error("Non-enemy ran into something");
				}
				return enemy.doesCollideWithTile(tile);
			}
		);

		this.physics.add.collider(this.stuffLayer, player, undefined, () => {
			if (this.isPlayerUsingPower() && this.getActivePower() === "SpiritCard") {
				return false;
			}
			if (player.data.get(DataKeys.IsPlantCardGrappleActive)) {
				return false;
			}
			return true;
		});
		this.physics.add.collider(
			this.stuffLayer,
			this.enemyManager.enemies,
			undefined,
			(enemy, tile) => {
				if (!isDynamicSprite(enemy)) {
					console.error(enemy);
					throw new Error("Non-sprite ran into something");
				}
				if (!isEnemy(enemy)) {
					throw new Error("Non-enemy ran into something");
				}
				return enemy.doesCollideWithTile(tile);
			}
		);
	}

	#setUpSwordAndPowerCollisions(): void {
		const sword = getPhysicsSpriteOrThrow("sword");
		this.physics.add.overlap(
			sword,
			this.enemyManager.enemies,
			(_, enemy) => {
				if (!isDynamicSprite(enemy)) {
					throw new Error("Enemy sprite is not valid for hitboxing with sword");
				}
				this.playerHitEnemy(enemy);
			},
			() => {
				return sword.data.get(DataKeys.SwordAttackActive);
			}
		);

		const power = getPhysicsSpriteOrThrow("power");
		this.physics.add.overlap(power, this.enemyManager.enemies, (_, enemy) => {
			if (!isDynamicSprite(enemy)) {
				throw new Error("Enemy sprite is not valid for hitboxing with power");
			}
			this.playerHitEnemy(enemy);
		});

		this.physics.add.overlap(power, this.landLayer, (_, tile) => {
			if (isTilemapTile(tile)) {
				this.#handlePowerCollideTile(tile);
			}
		});
		this.physics.add.overlap(power, this.stuffLayer, (_, tile) => {
			if (isTilemapTile(tile)) {
				this.#handlePowerCollideTile(tile);
			}
		});
	}

	#setUpPlayerConditions(): void {
		MainEvents.on(Events.ConfusePlayer, (_: boolean, duration?: number) => {
			if (this.isPlayerInvincible() || this.isPlayerHiddenInvincible()) {
				return;
			}
			this.makePlayerConfused(duration);
		});
		MainEvents.on(Events.StunPlayer, (setting: boolean) =>
			this.setPlayerStunned(setting)
		);
		MainEvents.on(Events.FreezePlayer, (setting: boolean) => {
			if (
				setting === true &&
				(this.isPlayerInvincible() || this.isPlayerHiddenInvincible())
			) {
				return;
			}
			this.setPlayerFrozen(setting);
		});
	}

	#setUpLightAndDarkness(): void {
		MainEvents.on(Events.MakeRoomDark, () => {
			this.enableDarkRoom();
		});
		MainEvents.on(Events.MakeRoomLight, () => {
			this.disableDarkRoom();
		});
	}

	#setUpEnemyCollider(): void {
		const player = getPlayerOrThrow();
		const playerDamageHitbox = getPhysicsSpriteOrThrow("playerDamageHitbox");
		// This is an overlap rather than a collider because separating the
		// bodies would only ever move the enemy (the hitbox follows the player)
		// and since the hitbox is moved by position rather than velocity, Arcade
		// physics can shove the enemy a long way, sometimes toward the player.
		this.enemyCollider = this.physics.add.overlap(
			playerDamageHitbox,
			this.enemyManager.enemies,
			(playerDamageHitbox, enemy) => {
				if (!isDynamicSprite(playerDamageHitbox) || !isDynamicSprite(enemy)) {
					return;
				}
				const damage = enemy.data.get(DataKeys.EnemyTouchDamage) ?? 1;
				this.enemyHitPlayer({ source: enemy, damage });
			},
			(_, enemy) => {
				if (!isDynamicSprite(enemy)) {
					return false;
				}
				if (enemy.data.get(DataKeys.IsPlantCardGrappleActive)) {
					return false;
				}
				if (this.isPlayerInvincible() || this.isPlayerHiddenInvincible()) {
					return false;
				}
				if (player.data.get(DataKeys.IsPlantCardGrappleActive)) {
					return false;
				}
				if (!enemy.visible || !enemy.active) {
					return false;
				}
				// Dying enemies should be stunned but that doesn't appear to be true
				// here for some reason so we check isDying and isStunned here also.
				if ("isDying" in enemy && enemy.isDying) {
					return false;
				}
				if ("isStunned" in enemy && enemy.isStunned) {
					return false;
				}
				if (enemy.data?.get(DataKeys.Stunned)) {
					return false;
				}
				if (enemy.data?.get(DataKeys.Staggered)) {
					return false;
				}
				if (enemy.data?.get(DataKeys.IsHarmless)) {
					return false;
				}
				return true;
			}
		);
	}

	#setUpCamera(): void {
		this.cameras.main.setBackgroundColor("black");

		// Focus the camera on the room that the player currently is in.
		const tileWidth = 16;
		const tileHeight = 16;
		const player = getPlayerOrThrow();
		const room = getRoomForPoint(
			getMap(),
			player.x + tileWidth,
			player.y + tileHeight
		);
		this.playMusicForRegion(getRegionFromRoomName(room.name));
		this.respawnRegion(getRegionFromRoomName(room.name));
		this.#moveCameraToRoom(room);
	}

	#moveCameraToRoom(room: Phaser.Types.Tilemaps.TiledObject) {
		this.lastDialogData = undefined;
		const camera = this.cameras.main;

		if (
			room.x === undefined ||
			room.y === undefined ||
			!room.height ||
			!room.width
		) {
			throw new Error("Cannot move camera: Room has no position or size");
		}
		this.physics.world.setBounds(room.x, room.y, room.width, room.height);

		const player = getPlayerOrThrow();
		camera.startFollow(player);

		setActiveRoom(room);
		this.enteredRoomAt = this.time.now;
		hideAllRoomsExcept(
			getMap(),
			this.enemyManager.enemies,
			[
				...ItemComponent.values(),
				...this.createdTiles,
				...this.createdMovingPlatforms,
				...this.createdDoors,
				...this.createdFinalDoors,
				...this.createdSavePoints,
			],
			room,
			this.spawnPoints
		);

		this.createEnemiesInRoom();

		this.closeGatePillars();

		this.cacheTilesInRoom();

		this.toggleLightsInRoom();

		this.recordRoomVisit(room.name);
	}

	toggleLightsInRoom() {
		const player = getPlayerOrThrow();
		if (isPlayerInMetaArea(getMap(), player, MapMetaKeys.DarknessAreaName)) {
			this.enableDarkRoom();
		} else {
			this.disableDarkRoom();
		}
	}

	#lockDoor(door: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody): void {
		const currentFrame = parseInt(door.frame.name);
		if (!LockableDoorSpriteIndices.includes(currentFrame)) {
			return;
		}
		// Replace each door sprite with appropriate angle locked sprite
		door.setFrame(currentFrame + 1);
		// Mark each door as locked
		door.data.set(DataKeys.LockedDoor, true);
	}

	#unlockDoor(door: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody): void {
		if (!door.data.get(DataKeys.LockedDoor)) {
			return;
		}
		// Replace each door sprite with appropriate angle unlocked sprite
		door.setFrame(parseInt(door.frame.name) - 1);
		// Mark each door as unlocked
		door.data.set(DataKeys.LockedDoor, false);
	}

	#unlockDoorsInRoom() {
		const activeRoom = getActiveRoom();
		if (!activeRoom) {
			return;
		}
		// Find all doors in room marked as unlockable
		const doorsInRoom = getDoorsInRoom(this.createdDoors, activeRoom);
		doorsInRoom.forEach((door) => {
			if (door.data.get(MapMetaKeys.DoorUnlockAfterEnemiesDefeat)) {
				this.#unlockDoor(door);
			}
		});
	}

	recordRoomVisit(roomName: string) {
		addVisitedRoom(this.registry, roomName);
		if (!roomName.includes("Secret")) {
			return;
		}
		const secretRoomsFound: string[] =
			getDataFromRegistry(this.registry, "SecretRoomsFound") ?? [];
		if (secretRoomsFound.some((foundRoomName) => foundRoomName === roomName)) {
			return;
		}
		secretRoomsFound.push(roomName);
		saveDataToRegistry(this.registry, "SecretRoomsFound", secretRoomsFound);
	}

	openGatePillars() {
		// Note: make sure there's only one per room
		const gatePillar = this.createdTiles.find(
			(tile) =>
				tile.name === "GatePillar" &&
				tile.visible === true &&
				!tile.data.get(DataKeys.OpenGate)
		);
		if (!gatePillar) {
			return;
		}
		const gatePosition = new Phaser.Math.Vector2(gatePillar.x, gatePillar.y);
		gatePillar.data.set(DataKeys.OpenGate, true);
		this.createdTiles
			.filter((tile) => tile.name === "GateWall" && tile.visible === true)
			.forEach((tile) => {
				if (!tile.data.get(DataKeys.OriginalPosition)) {
					const tilePosition = new Phaser.Math.Vector2(tile.x, tile.y);
					tile.data.set(DataKeys.OriginalPosition, tilePosition);
				}
				this.tweens.killTweensOf(tile);
				this.tweens.add({
					targets: tile,
					x: gatePosition.x,
					y: gatePosition.y,
					duration: config.gateCloseSpeed * 2,
				});
			});
	}

	updateGatePillars() {
		const gatePillar = this.createdTiles.find(
			(tile) => tile.name === "GatePillar" && tile.visible === true
		);
		if (!gatePillar) {
			return;
		}
		const gatePosition = new Phaser.Math.Vector2(gatePillar.x, gatePillar.y);
		const player = getPlayerOrThrow();
		const distance = Phaser.Math.Distance.BetweenPoints(
			gatePosition,
			player.body.center
		);
		let gateAwareDistance = config.gateAwareDistance;
		if (gatePillar.data?.get("gateAwareDistance")) {
			gateAwareDistance = gatePillar.data?.get("gateAwareDistance");
		}
		if (distance > gateAwareDistance) {
			this.openGatePillars();
			return;
		}
		this.closeGatePillars();
	}

	closeGatePillars() {
		const gatePillar = this.createdTiles.find(
			(tile) => tile.name === "GatePillar" && tile.data?.get(DataKeys.OpenGate)
		);
		if (!gatePillar) {
			return;
		}
		let gateCloseSpeed =
			gatePillar.data.get("gateCloseSpeed") ?? config.gateCloseSpeed;
		gatePillar.data.set(DataKeys.OpenGate, false);
		this.createdTiles
			.filter((tile) => tile.name === "GateWall")
			.forEach((tile) => {
				const tilePosition = tile.data.get(DataKeys.OriginalPosition);
				if (tilePosition) {
					this.tweens.killTweensOf(tile);
					this.tweens.add({
						targets: tile,
						x: tilePosition.x,
						y: tilePosition.y,
						duration: gateCloseSpeed,
					});
				}
			});
	}

	#findSpriteWithMapId(
		mapId: string | number,
		layer: string,
		createdTiles: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[]
	):
		| {
				tile: Phaser.Types.Tilemaps.TiledObject;
				sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;
		  }
		| undefined {
		const tile = getMap().findObject(
			layer,
			(obj: unknown) => getObjectId(obj) === mapId
		);
		if (!tile) {
			throw new Error(`No tile found matching map ID ${mapId}`);
		}
		const sprite = createdTiles.find((tileSprite) => {
			const tileSpriteObjectId = tileSprite.data.get(DataKeys.ItemObjectId);
			if (!tileSpriteObjectId) {
				throw new Error(
					`No object ID found for sprite when searching for for map ID ${mapId}`
				);
			}
			return tile.id === tileSprite.data.get(DataKeys.ItemObjectId);
		});
		if (!sprite) {
			throw new Error(
				`No sprite found matching tile ID ${tile.id} for map ID ${mapId}`
			);
		}
		return { tile, sprite };
	}

	handleCollideDoor(door: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		const destinationId = door.data.get(DataKeys.DoorTarget);
		if (!destinationId) {
			throw new Error("Hit door without destination id");
		}

		const doorDirection = door.data.get("doordirection");
		if (doorDirection === undefined) {
			throw new Error("Door has no destination direction");
		}

		if (this.#getPlayerDirection() !== doorDirection) {
			return;
		}

		if (door.data.get(DataKeys.LockedDoor)) {
			const player = getPlayerOrThrow();
			player.body.stop();
			return;
		}

		// Pause the game so we don't have to deal with multiple collisions etc while changing rooms.
		this.physics.pause();

		const destinationDoor = this.#findSpriteWithMapId(
			destinationId,
			"Doors",
			this.createdDoors
		);
		if (!destinationDoor) {
			throw new Error("Hit door without destination");
		}

		const destinationDirection =
			destinationDoor.sprite.data.get("doordirection");
		if (destinationDirection === undefined) {
			throw new Error("Hit door without destination direction");
		}
		const shouldDoorLockAfterExit = destinationDoor.sprite.data.get(
			MapMetaKeys.DoorLockAfterExit
		);

		// if the player enters a door, teleport them just past the corresponding door
		const [destinationX, destinationY] = getDoorDestinationCoordinates(
			destinationDoor.tile,
			destinationDirection
		);

		const room = getRoomForPoint(getMap(), destinationX, destinationY);
		if (room.name === getActiveRoom()?.name) {
			this.physics.resume();
			return;
		}

		const activeRoom = getActiveRoom();
		const previousRegion = activeRoom
			? getRegionFromRoomName(activeRoom.name)
			: undefined;
		const newRegion = getRegionFromRoomName(room.name);
		const isRegionTransition = previousRegion !== newRegion;
		const fadeTime = isRegionTransition
			? config.regionTransitionFadeTime
			: config.roomTransitionFadeTime;

		MainEvents.emit(Events.LeavingRoom);
		this.setPlayerStunned(true);
		this.setPlayerHiddenInvincible(true);
		this.cameras.main.fadeOut(
			fadeTime,
			0,
			0,
			0,
			(_: unknown, progress: number) => {
				if (progress === 1) {
					if (isRegionTransition && previousRegion) {
						this.showNotice(
							getRegionName(newRegion),
							config.newRegionMessageTime
						);
						this.playMusicForRegion(getRegionFromRoomName(room.name));
						this.respawnRegion(newRegion);
					}
					this.#movePlayerToPoint(destinationX, destinationY);
					this.setPlayerStunned(false);
					this.setPlayerHiddenInvincible(false);
					this.cameras.main.fadeIn(fadeTime);
					if (shouldDoorLockAfterExit && destinationDoor) {
						this.#lockDoor(destinationDoor.sprite);
						const areAnyMonstersInRoom = areMonstersInRoom(this.enemyManager);
						if (!areAnyMonstersInRoom) {
							this.#unlockDoorsInRoom();
						}
					}
					this.physics.resume();
					MainEvents.emit(Events.EnteredRoom);
				}
			}
		);
	}

	respawnRegion(region: Region) {
		this.enemyManager.enemies.clear(true, true);
		this.spawnPoints =
			getMap().filterObjects("Creatures", (point) => {
				if (!hasXandY(point)) {
					return false;
				}
				return isPointInRegion(getMap(), point.x, point.y, region);
			}) ?? [];
	}

	checkForGameOver() {
		if (this.getPlayerHitPoints() <= 0 && !this.isGameOver) {
			this.setPlayerHiddenInvincible(true);
			const player = getPlayerOrThrow();
			player.stop();
			player.body.setVelocity(0);
			this.enemyCollider.active = false;
			this.time.addEvent({
				delay: config.preGameOverTime,
				callback: () => {
					this.gameOver();
				},
			});
		}
	}

	#updateEnemies() {
		const player = getPlayerOrThrow();
		this.enemyManager.enemies.getChildren().forEach((enemy) => {
			if (!isDynamicSprite(enemy)) {
				return;
			}
			if (enemy.data.get(DataKeys.IsPlantCardGrappleActive)) {
				const distance = Phaser.Math.Distance.BetweenPoints(
					enemy.body.center,
					player.body.center
				);
				if (distance < 40) {
					enemy.body.stop();
					enemy.data.set(DataKeys.Stunned, false);
					enemy.data.set(DataKeys.IsPlantCardGrappleActive, false);
					enemy.data.set(DataKeys.Staggered, true);
					this.time.addEvent({
						delay: config.plantCardStunTime,
						callback: () => {
							enemy?.data?.set(DataKeys.Staggered, false);
						},
					});
					this.#endPowerUse();
				}
			}

			// Note that enemies should avoid rendering if they are not active!
			enemy.update();
		});
	}

	update() {
		this.checkForGameOver();

		const power = getPhysicsSpriteOrThrow("power");
		if (this.isPlayerUsingPower() && this.getActivePower() === "PlantCard") {
			this.#drawPlantCardLine(new Phaser.Math.Vector2(power.x, power.y));
		}
		this.#updateEnemies();
		this.updatePlayer();
		this.updateRoom();
		this.updateGatePillars();
		this.#updateOneWayGates();
		this.#updateVisibilityMask();
		this.#updateMovingPlatforms();
	}

	#updateMovingPlatforms(): void {
		MovingPlatform.forEach((platform) => {
			platform.update();
		});
	}

	updateRoom() {
		this.checkForPowerHitTiles();
		this.updateAppearingTiles();
		this.checkForSwordHitTiles();
	}

	#destroyCreatedTile(
		tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		animation: string = "explode"
	) {
		this.cameras.main.shake(200, 0.004);
		vibrate(this, 1, 200);

		this.rockDestroySound.play();
		tile.setOrigin(0.6, 0.5);
		const finishDestroyingTile = () => {
			this.createdTiles = this.createdTiles.filter((tileA) => tileA !== tile);
			this.stuffLayer.removeTileAtWorldXY(tile.x, tile.y);
			tile.destroy();
		};
		if (animation) {
			tile.anims.play("explode", true);
			tile.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
				finishDestroyingTile();
			});
		} else {
			finishDestroyingTile();
		}
	}

	checkForSwordHitTiles() {
		if (!this.isPlayerSwordActive()) {
			return;
		}

		const sword = getPhysicsSpriteOrThrow("sword");
		this.createdTiles.forEach((tile) => {
			if (!this.physics.overlap(sword, tile)) {
				return;
			}
			if (tile.data.get(DataKeys.DestroyedBySword)) {
				this.#destroyCreatedTile(tile, "");
				return;
			}
			if (tile.data.get(DataKeys.IsSwitch)) {
				this.#hitSwitch(tile);
				return;
			}
		});
	}

	#hitSwitch(tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody): void {
		if (tile.data.get(DataKeys.IsSwitchPressed)) {
			return;
		}
		tile.setTint(0x00ff00);
		tile.data.set(DataKeys.IsSwitchPressed, true);
		this.tweens.add({
			targets: tile,
			rotation: Phaser.Math.DegToRad(180),
			duration: config.barrierMovementSpeed,
		});
		const tileId = tile.data.get(DataKeys.ItemObjectId);
		const switchesPressed =
			getDataFromRegistry(this.registry, "SwitchesPressed") ?? [];
		switchesPressed.push(tileId);
		saveDataToRegistry(this.registry, "SwitchesPressed", switchesPressed);
		this.#findBarriersForSwitch(tile).forEach((barrier) => {
			this.#openBarrier(barrier);
		});
	}

	#openBarrier(
		barrier: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): void {
		if (barrier.data.get(DataKeys.OpenGate)) {
			return;
		}
		const originalPosition = new Phaser.Math.Vector2(barrier.x, barrier.y);
		const newX = (() => {
			switch (barrier.data.get(DataKeys.GateOpenDirection)) {
				case SpriteLeft:
					return barrier.x - barrier.width;
				case SpriteRight:
					return barrier.x + barrier.width;
				default:
					return barrier.x;
			}
		})();
		const newY = (() => {
			switch (barrier.data.get(DataKeys.GateOpenDirection)) {
				case SpriteUp:
					return barrier.y - barrier.height;
				case SpriteDown:
					return barrier.y + barrier.height;
				default:
					return barrier.y;
			}
		})();
		barrier.data.set(DataKeys.OriginalPosition, originalPosition);
		barrier.data.set(DataKeys.OpenGate, true);
		this.tweens.killTweensOf(barrier);
		this.tweens.add({
			targets: barrier,
			x: newX,
			y: newY,
			duration: config.barrierMovementSpeed,
		});
	}

	// A one-way gate is a Transient using an open door tile with a
	// `oneWayDirection` property. It can be walked through in that direction but
	// blocks movement back the other way. While the player is on the far side it
	// shows the closed version of the door (the next frame, like locked room
	// doors) so it looks like it shut behind them.
	#setUpOneWayGate(
		gate: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): void {
		const direction = gate.data.get(DataKeys.OneWayDirection);
		if (!isSpriteDirection(direction)) {
			return;
		}
		// Only the face on the far side is solid, so walking into the gate from
		// the near side passes through it. Once the player is past, they bump
		// into that face when trying to walk back.
		gate.body.checkCollision.up = direction === SpriteUp;
		gate.body.checkCollision.right = direction === SpriteRight;
		gate.body.checkCollision.down = direction === SpriteDown;
		gate.body.checkCollision.left = direction === SpriteLeft;
		// Draw the gate under the player so they appear to walk through it.
		gate.setDepth(config.playerDepth - 1);
	}

	#updateOneWayGates(): void {
		const player = getPlayerOrThrow();
		this.createdTiles.forEach((gate) => {
			const direction = gate.data?.get(DataKeys.OneWayDirection);
			if (!isSpriteDirection(direction) || !gate.visible) {
				return;
			}
			const openFrame: number =
				gate.data.get(DataKeys.OneWayGateOpenFrame) ??
				parseInt(gate.frame.name);
			gate.data.set(DataKeys.OneWayGateOpenFrame, openFrame);
			if (!LockableDoorSpriteIndices.includes(openFrame)) {
				return;
			}
			const isPast = (() => {
				switch (direction) {
					case SpriteRight:
						return player.body.left >= gate.body.right;
					case SpriteLeft:
						return player.body.right <= gate.body.left;
					case SpriteDown:
						return player.body.top >= gate.body.bottom;
					default:
						return player.body.bottom <= gate.body.top;
				}
			})();
			const wasClosed = parseInt(gate.frame.name) !== openFrame;
			if (isPast === wasClosed) {
				return;
			}
			gate.setFrame(isPast ? openFrame + 1 : openFrame);
			if (isPast) {
				this.cameras.main.shake(100, 0.004);
			}
		});
	}

	#restoreSwitches(): void {
		const switchesPressed =
			getDataFromRegistry(this.registry, "SwitchesPressed") ?? [];
		switchesPressed.forEach((tileId) => {
			const tile = this.#findSpriteWithMapId(
				tileId,
				"Transients",
				this.createdTiles
			);
			if (tile) {
				this.#hitSwitch(tile.sprite);
			}
		});
	}

	#findBarriersForSwitch(
		switchTile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] {
		return this.createdTiles.filter((tile) => {
			const controllerKey = tile.data.get(DataKeys.ControlledBy);
			if (!controllerKey) {
				return false;
			}
			const controller = this.#findSpriteWithMapId(
				controllerKey,
				"Transients",
				this.createdTiles
			);
			if (controller?.sprite === switchTile) {
				return true;
			}
			return false;
		});
	}

	checkForPowerHitTiles() {
		if (!this.isPlayerUsingPower()) {
			return;
		}

		const power = getPhysicsSpriteOrThrow("power");
		this.createdTiles.forEach((tile) => {
			if (this.physics.overlap(power, tile)) {
				if (!tile.visible) {
					return;
				}
				if (!tile.x || !tile.y) {
					return;
				}
				switch (this.getActivePower()) {
					case "WindCard":
						this.checkForWindCardHitTile(tile);
						break;
					case "PlantCard":
						this.checkForPlantCardHitTile(tile);
						break;
					case "FireCard":
						this.checkForFireCardHitTile(tile);
						break;
				}
			}
		});
	}

	checkForPlantCardHitTile(
		tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	) {
		const isAffectedByPower = tile.data.get(DataKeys.IsPlantCardTarget);
		if (!isAffectedByPower) {
			return;
		}
		const player = getPlayerOrThrow();
		const power = getPhysicsSpriteOrThrow("power");
		if (
			player.data.get(DataKeys.IsPlantCardGrappleActive) ||
			power.anims.isPaused
		) {
			return;
		}

		// The plant card moves you next to the target, over any land obstacle
		player.data.set(DataKeys.IsPlantCardGrappleActive, true);
		power.anims.pause();
		power.body.stop();
		this.#movePlayerTowardTileWithPlantCard(tile.body.center);
	}

	#movePlayerTowardTileWithPlantCard(tile: { x: number; y: number }): void {
		this.#playDashAnimation();
		const player = getPlayerOrThrow();
		const lastSafePosition = new Phaser.Math.Vector2(player.x, player.y);
		const velocity = createVelocityForDirection(
			config.plantCardPullVelocity,
			this.#getPlayerDirection()
		);
		player.body.setVelocity(velocity.x, velocity.y);
		let lastDistance = Phaser.Math.Distance.BetweenPoints(
			tile,
			player.body.center
		);
		let isMoving = true;
		this.time.addEvent({
			delay: 25,
			callback: () => {
				if (!isMoving) {
					return;
				}
				this.#drawPlantCardLine(new Phaser.Math.Vector2(tile.x, tile.y));
				const distance = Phaser.Math.Distance.BetweenPoints(
					tile,
					player.body.center
				);
				if (
					distance < 10 ||
					distance > lastDistance ||
					distance === lastDistance
				) {
					player.body.stop();
					isMoving = false;
					// If the player ends up inside a wall, hurt them and expel them.
					if (isSpriteInsideSolidTile(player, this.landLayer)) {
						this.enemyHitPlayer({ source: undefined, damage: 1 });
						player.setPosition(lastSafePosition.x, lastSafePosition.y);
					}
					this.#endPowerUse();
					player.data.set(DataKeys.IsPlantCardGrappleActive, false);
				}
				lastDistance = distance;
			},
			repeat: -1,
		});
	}

	checkForWindCardHitTile(
		tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	) {
		const isAffectedByPower = tile.data.get("affectedByWindCard");
		if (!isAffectedByPower) {
			return;
		}
		if (tile.data.get("beingPushed")) {
			return;
		}
		tile.data.set("beingPushed", true);

		// The wind card pushes tiles.
		const velocity = createVelocityForDirection(
			config.windCardPushSpeed,
			this.#getPlayerDirection()
		);
		tile.body.setVelocity(velocity.x, velocity.y);
		this.time.addEvent({
			delay: config.windCardPushTime,
			callback: () => {
				// Tile might have been destroyed before this happens
				if (tile.body?.setVelocity) {
					tile.body.setVelocity(0, 0);
					tile.data.set("beingPushed", false);
				}
			},
		});
	}

	checkForFireCardHitTile(
		tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	) {
		const isAffectedByPower = tile.data.get("affectedByFireCard");
		if (!isAffectedByPower) {
			this.#handlePowerCollideTile(tile);
			return;
		}

		const objectId: number | undefined = tile.data.get(DataKeys.ItemObjectId);
		this.createdTiles = this.createdTiles.filter((x) => x !== tile);
		tile.destroy();
		if (objectId !== undefined) {
			this.#respawnTransientTileLater(objectId);
		}

		this.#endPowerUse();
		makeFireExplosion(this, tile);
	}

	makeAppearingTileAppear(
		tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	) {
		const msAfterApproach: number = tile.data.get("msAfterApproach") ?? 0;
		let firstApproachedTime: number = tile.data.get("firstApproachedTime") ?? 0;

		// If the tile has no msAfterApproach, then it should appear immediately.
		if (msAfterApproach < 100) {
			this.showTransientTile(tile);
			return;
		}

		const tilePosition = new Phaser.Math.Vector2(tile.body.x, tile.body.y);
		const player = getPlayerOrThrow();
		const playerPosition = new Phaser.Math.Vector2(
			player.body.center.x,
			player.body.center.y
		);
		const distanceToActivate: number =
			this.data.get("distanceToActivate") ?? config.distanceToActivateTransient;

		// If you haven't gotten close to the tile, do nothing.
		if (tilePosition.distance(playerPosition) > distanceToActivate) {
			return;
		}

		// Record the time when you get close to it.
		if (!firstApproachedTime) {
			firstApproachedTime = this.time.now;
			tile.data.set("firstApproachedTime", firstApproachedTime);
		}

		// If the time since you've gotten close is greater than the time it
		// should appear, make it appear.
		const timeSinceApproach = this.time.now - firstApproachedTime;
		if (timeSinceApproach < msAfterApproach) {
			return;
		}

		const previewBeforeAppear: number =
			tile.data.get("previewBeforeAppear") ?? 0;
		if (previewBeforeAppear > 0) {
			return this.dropTransientTile(tile, previewBeforeAppear);
		}

		this.showTransientTile(tile);
	}

	updateAppearingTiles() {
		const activeRoom = getActiveRoom();
		const transientTiles = activeRoom
			? getItemsInRoom(this.createdTiles, activeRoom)
			: [];

		// Don't consider tiles which are already visible.
		const appearingTiles = transientTiles.filter(
			(tile) => tile.visible === false
		);

		appearingTiles.forEach((tile) => {
			// Tiles with `manualActivation` must be explicitly shown.
			if (tile.data.get("manualActivation") === true) {
				return;
			}

			this.makeAppearingTileAppear(tile);
		});
	}

	dropTransientTile(
		tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		speed: number
	) {
		const shadow = createShadowSprite({ scene: this, x: tile.x, y: tile.y });

		tile.setVisible(true);
		const tileFinalHeight = tile.y;
		const tileInitialHeight = 70;
		const tileInitialAlpha = 0.4;
		let height = tile.y - tileInitialHeight;
		tile.setAlpha(tileInitialAlpha);
		tile.setPosition(tile.x, height);

		this.tweens.add({
			targets: tile,
			x: tile.x,
			y: tileFinalHeight,
			duration: speed,
			onComplete: () => {
				this.showTransientTile(tile);
				shadow?.destroy();
			},
		});
	}

	stopSoundEffects() {
		Object.keys(soundKeys).forEach((key) => {
			this.sound.stopByKey(key);
		});
	}

	showSign(title: string) {
		this.stopSoundEffects();
		if (title === "TutorialSign") {
			this.showDialog({
				heading: "The door is shut",
				text: "Once, cards of power protected the kingdoms, but the cards have been lost.",
			});
		}
		if (title === "KeySign") {
			this.showDialog({
				heading: "Find the six keys",
				text: "Collect six keys to open the path to the monster who stole the card of kings.",
			});
		}
		if (title === "MapSign") {
			this.showDialog({
				heading: "View the map",
				text: `Press ${getButtonNames(this).map} to pause and view the map.`,
			});
		}
		if (title === "SummoningSign") {
			this.showDialog({
				heading: "I summon you from the past",
				text: "Your soul is bound to the lantern light and can be rekindled there.",
			});
		}
	}

	showTransientTile(tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		tile.setVisible(true);
		tile.setAlpha(1);
		tile.data.set("hidden", false);
		tile.body.pushable = false;
		const player = getPlayerOrThrow();
		const playerDamageHitbox = getPhysicsSpriteOrThrow("playerDamageHitbox");
		this.physics.add.collider(
			player,
			tile,
			() => {
				if (
					!tile.data?.get(DataKeys.IgnoredByPlantCard) &&
					player.data.get(DataKeys.IsPlantCardGrappleActive)
				) {
					// In case we were being pulled by the PlantCard
					player.data.set(DataKeys.IsPlantCardGrappleActive, false);
					this.#endPowerUse();
				}

				if (tile.name.endsWith("Sign")) {
					this.showSign(tile.name);
				}
			},
			() => {
				if (
					tile.data?.get(DataKeys.IgnoredByPlantCard) &&
					player.data.get(DataKeys.IsPlantCardGrappleActive)
				) {
					return false;
				}
				if (
					tile.data?.get("affectedBySpiritCard") &&
					this.isPlayerUsingPower() &&
					this.getActivePower() === "SpiritCard"
				) {
					return false;
				}
			}
		);
		this.physics.add.collider(
			this.enemyManager.enemies,
			tile,
			(_, enemy) => {
				if (!isDynamicSprite(enemy)) {
					return;
				}
				if (tile.body.velocity.x === 0 && tile.body.velocity.y === 0) {
					return;
				}
				this.sendHitToEnemy(enemy, 1);
			},
			(tile, enemy) => {
				if (!isDynamicSprite(enemy)) {
					console.error(enemy);
					throw new Error("Non-sprite ran into something");
				}
				if (!isEnemy(enemy)) {
					console.error(enemy);
					throw new Error("Non-enemy ran into something");
				}
				return enemy.doesCollideWithTile(tile);
			}
		);
		this.physics.add.collider(this.stuffLayer, tile);
		// Allow destroying rocks by pushing into walls so you can't block
		// yourself in a room.
		this.physics.add.collider(this.landLayer, tile, (collideTile) => {
			if (!isDynamicSprite(collideTile)) {
				return;
			}
			if (collideTile.data.get("beingPushed")) {
				this.#destroyCreatedTile(tile);
			}
		});
		this.physics.add.collider(this.createdDoors, tile, (_, collideTile) => {
			if (!isDynamicSprite(collideTile)) {
				return;
			}
			if (collideTile.data.get("beingPushed")) {
				this.#destroyCreatedTile(tile);
			}
		});

		if (this.physics.overlap(playerDamageHitbox, tile)) {
			this.enemyHitPlayer({ source: undefined, damage: 1 });
		}

		this.createdTiles.push(tile);

		const activeRoom = getActiveRoom();
		if (activeRoom) {
			// Just in case the tile was created outside the current room.
			hideAllRoomsExcept(
				getMap(),
				this.enemyManager.enemies,
				[
					...ItemComponent.values(),
					...this.createdTiles,
					...this.createdMovingPlatforms,
					...this.createdDoors,
					...this.createdFinalDoors,
					...this.createdSavePoints,
				],
				activeRoom,
				this.spawnPoints
			);
		}
	}

	#hideHiddenItems() {
		ItemComponent.forEach((item) => {
			if (item.data.get("hidden")) {
				// If the item has been previous revealed, do not hide it.
				const itemId: number | undefined = item.data.get(DataKeys.ItemObjectId);
				const shownItems: number[] =
					getDataFromRegistry(this.registry, "itemsRevealed") ?? [];
				if (itemId && !shownItems.includes(itemId)) {
					item.setVisible(false);
					item.setActive(false);
				}
			}
		});
	}

	getAllHiddenItemsInRoom(): Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] {
		const activeRoom = getActiveRoom();
		return Array.from(ItemComponent.values()).filter((item) => {
			if (!activeRoom) {
				return false;
			}
			if (!isPointInRoom(item.x, item.y, activeRoom)) {
				return false;
			}
			if (!item.data.get("hidden")) {
				return false;
			}
			return true;
		});
	}

	showAllHiddenItemsInRoom() {
		this.getAllHiddenItemsInRoom().map((item) => {
			this.showHiddenItem(item);
		});
	}

	showHiddenItem(item: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		const itemId = item.data.get(DataKeys.ItemObjectId);
		if (itemId) {
			const shownItems =
				getDataFromRegistry(this.registry, "itemsRevealed") ?? [];
			shownItems.push(itemId);
			saveDataToRegistry(this.registry, "itemsRevealed", shownItems);
		}

		const effect = this.add.sprite(
			item.body.center.x,
			item.body.center.y,
			"character_appear",
			0
		);
		effect.setDepth(config.effectDepth);
		effect.anims.play("white_fire_circle", true);
		effect.anims.chain("appear");
		this.holyLoopSound.play();
		effect.on(Phaser.Animations.Events.ANIMATION_UPDATE, () => {
			const name = effect.anims.getName();
			const progress = effect.anims.getProgress();
			if (name === "appear" && progress > 0.8 && item?.data) {
				item.data.set("hidden", false);
				item.setVisible(true);
				item.setActive(true);
			}
		});
		effect.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			const name = effect.anims.getName();
			if (name === "white_fire_circle") {
				this.holyLoopSound.stop();
				this.appearSound.play();
			}
			if (name === "appear") {
				effect.destroy();
			}
		});
	}

	#hideAllTransientTiles() {
		this.createdTiles.forEach((item) => {
			item.setVisible(false);
			item.data.set("hidden", true);
		});
	}

	maybePickUpItem() {
		const player = getPlayerOrThrow();
		const touchingItem = getItemTouchingPlayer(
			Array.from(ItemComponent.values()),
			player
		);
		if (touchingItem && touchingItem.active) {
			switch (touchingItem.name) {
				case "Sword":
					this.pickUpSword();
					break;
				case "PotionBottle":
					this.pickUpPotionBottle();
					break;
				case "PotionVial":
					this.pickUpPotionVial();
					break;
				case "FullPotion":
					this.pickUpFullPotion();
					break;
				case "CrownCard":
					this.cameras.main.fadeOut(
						1000,
						0,
						0,
						0,
						(_: unknown, progress: number) => {
							if (progress === 1) {
								this.scene.stop();
								this.scene.get("Overlay")?.scene.stop();
								this.scene.start("Victory");
							}
						}
					);
					break;
				case "ClockCard":
				case "RangeCard":
				case "ShieldCard":
				case "MountainCard":
				case "SwordCard":
				case "FishCard":
				case "FeatherCard":
				case "HeartCard":
				case "PotionCard":
				case "HurtCard":
					this.pickUpAura(touchingItem.name);
					break;
				case "PlantCard":
				case "WindCard":
				case "IceCard":
				case "FireCard":
				case "SpiritCard":
				case "CloudCard":
					this.pickUpCard(touchingItem.name);
					break;
				case "HalfHeart":
					this.#pickUpHalfHeart();
					break;
				case "Heart":
					this.#pickUpHeartPiece();
					break;
				case "Key":
					this.pickUpKey();
					break;
				case "AuraCrystal":
					this.pickUpAuraCrystal();
					break;
				default:
					return;
			}
			this.removeItem(touchingItem);
		}
	}

	findItemObjectMatchingCreatedItem(
		item: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	) {
		return getMap().findObject("Items", (obj) => {
			if (!hasId(obj)) {
				return false;
			}
			if (obj.id === item.data.get(DataKeys.ItemObjectId)) {
				return true;
			}
			return false;
		});
	}

	removeItem(itemToRemove: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		ItemComponent.delete(itemToRemove.data.get(DataKeys.ItemObjectId));
		const itemsRemoved =
			getDataFromRegistry(this.registry, "itemsRemoved") ?? [];
		const itemObject = this.findItemObjectMatchingCreatedItem(itemToRemove);
		if (!itemObject) {
			return;
		}
		itemsRemoved.push(itemObject.id);
		saveDataToRegistry(this.registry, "itemsRemoved", itemsRemoved);
		itemToRemove.destroy();
	}

	getPlayerHitPoints(): number {
		return (
			getDataFromRegistry(this.registry, "playerHitPoints") ??
			config.playerInitialHitPoints
		);
	}

	getPlayerTotalHitPoints(): number {
		return (
			getDataFromRegistry(this.registry, "playerTotalHitPoints") ??
			config.playerInitialTotalHitPoints
		);
	}

	setPlayerHitPoints(hitPoints: number) {
		const playerTotalHitPoints = this.getPlayerTotalHitPoints();
		hitPoints = Phaser.Math.Clamp(hitPoints, 0, playerTotalHitPoints);
		saveDataToRegistry(this.registry, "playerHitPoints", hitPoints);
	}

	setKeyCount(count: number) {
		saveDataToRegistry(this.registry, "keyCount", count);
	}

	getKeyCount(): number {
		return getDataFromRegistry(this.registry, "keyCount") ?? 0;
	}

	pickUpAuraCrystal() {
		const crystalsFound =
			getDataFromRegistry(this.registry, "AuraCrystalsFound") ?? 0;
		saveDataToRegistry(this.registry, "AuraCrystalsFound", crystalsFound + 1);
		this.sound.play("bonus");
		this.sound.get("bonus").on(Phaser.Sound.Events.COMPLETE, () => {
			this.stopSoundEffects();
		});
		this.showDialog({
			heading: "An Aura Crystal!",
			text: `You can now have ${getMaxActiveAuras(
				this.registry
			)} aura cards active at once.`,
		});
	}

	pickUpKey() {
		this.sound.play("key");
		this.setKeyCount(this.getKeyCount() + 1);
		this.sound.get("key").on(Phaser.Sound.Events.COMPLETE, () => {
			this.stopSoundEffects();
		});
		this.showDialog({
			heading: "A Key",
			text: "Collect six of these to open the Golden door.",
		});
	}

	#pickUpHeartPiece() {
		this.sound.play("heart");
		let playerTotalHitPoints = this.getPlayerTotalHitPoints();
		playerTotalHitPoints += 1;
		saveDataToRegistry(
			this.registry,
			"playerTotalHitPoints",
			playerTotalHitPoints
		);
		this.restorePlayerHitPoints();
	}

	#pickUpHalfHeart() {
		const currentHalfHearts = getDataFromRegistry(
			this.registry,
			"playerHalfHearts"
		);
		if (currentHalfHearts) {
			saveDataToRegistry(this.registry, "playerHalfHearts", 0);
			this.#pickUpHeartPiece();
			this.showDialog({
				heading: "Half a heart",
				text: "You have collected two of these. You gain a full heart!",
			});
			return;
		}

		this.sound.play("heart");
		saveDataToRegistry(this.registry, "playerHalfHearts", 1);
		this.restorePlayerHitPoints();
		this.showDialog({
			heading: "Half a heart",
			text: "Collect two of these to increase your total hit points!",
		});
	}

	#getPlayerDirection(): SpriteDirection {
		const player = getPlayerOrThrow();
		return player.data.get(DataKeys.PlayerDirection) ?? SpriteDown;
	}

	setPlayerDirection(direction: SpriteDirection) {
		const player = getPlayerOrThrow();
		player.data.set(DataKeys.PlayerDirection, direction);
	}

	playCardAnimation(card: Powers) {
		// Face right
		this.setPlayerDirection(SpriteRight);
		this.setPlayerIdleFrame();
		this.#updatePowerHitbox();
		const power = getPhysicsSpriteOrThrow("power");
		power.setRotation(Phaser.Math.DegToRad(0));

		// Play power animation
		switch (card) {
			case "IceCard":
				power.setVelocity(config.icePowerVelocity, 0);
				power.anims.play("ice-power-right", true);
				break;
			case "SpiritCard":
				this.playSpiritPowerAnimation();
				break;
			case "CloudCard":
				power.anims.play("cloud-power", true);
				break;
			case "FireCard":
				power.setVelocity(config.firePowerVelocity, 0);
				power.anims.play("fire-power-right", true);
				break;
			case "PlantCard":
				power.anims.play("plant-power-right", true);
				break;
			case "WindCard":
				power.anims.play("wind-power-right", true);
				break;
		}
	}

	pickUpAura(card: Auras) {
		this.equipAura(card);
		this.sound.play("bonus");
		this.setPlayerHiddenInvincible(true);
		this.setPlayerStunned(true);
		this.time.addEvent({
			delay: config.gotItemFreeze,
			callback: () => {
				this.stopSoundEffects();
				this.showDialog({
					heading: getCardNameForPower(card),
					text:
						getAuraDescription(card) +
						`\r\nPress ${getButtonNames(this).auras} to manage aura cards.`,
				});
				this.setPlayerHiddenInvincible(false);
				this.setPlayerStunned(false);
			},
		});
	}

	pickUpCard(card: Powers) {
		this.equipPower(card);
		this.playCardAnimation(card);
		this.sound.play("bonus");
		this.setPlayerHiddenInvincible(true);
		this.setPlayerStunned(true);
		this.time.addEvent({
			delay: config.gotItemFreeze,
			callback: () => {
				this.stopSoundEffects();
				this.showDialog({
					heading: getCardNameForPower(card),
					text: `Press ${
						getButtonNames(this).power
					} to use the power.\r\nPress ${
						getButtonNames(this).rotatePower
					} to change the active power.`,
				});
				this.setPlayerHiddenInvincible(false);
				this.setPlayerStunned(false);
			},
		});
	}

	restorePlayerHitPoints(count?: number | undefined) {
		const playerTotalHitPoints = this.getPlayerTotalHitPoints();
		if (count && count > playerTotalHitPoints) {
			count = playerTotalHitPoints;
		}
		if (count) {
			this.setPlayerHitPoints(
				Phaser.Math.Clamp(
					this.getPlayerHitPoints() + count,
					0,
					playerTotalHitPoints
				)
			);
		} else {
			this.setPlayerHitPoints(playerTotalHitPoints);
		}
		this.heartCardTimer?.remove();
		this.heartCardTimer = undefined;
	}

	restorePlayerPotions() {
		this.setPotionCount(this.getPotionTotalCount());
	}

	pickUpFullPotion() {
		this.setPotionCount(this.getPotionTotalCount());
		this.appearSound.play();
	}

	pickUpPotionVial() {
		this.setPotionCount(
			Math.min(this.getPotionCount() + 1, this.getPotionTotalCount())
		);
		this.appearSound.play();
	}

	pickUpPotionBottle() {
		const isFirstBottle = this.#gainPotionBottle();
		if (isFirstBottle) {
			this.showDialog({
				heading: "A magic potion bottle!",
				text: `Hold ${
					getButtonNames(this).heal
				} to restore your health. You can refill the bottle using potion vials found around the kingdoms.`,
			});
		} else {
			this.showDialog({
				heading: "A magic potion bottle!",
				text: "The amount of potion you can carry has increased!",
			});
		}
	}

	/**
	 * Returns true if this was the first potion bottle.
	 */
	#gainPotionBottle(): boolean {
		this.appearSound.play();
		this.appearSound.on(Phaser.Sound.Events.COMPLETE, () => {
			this.stopSoundEffects();
		});

		this.restorePlayerHitPoints();
		const isFirstBottle = this.getPotionTotalCount() === 0;
		if (isFirstBottle) {
			this.setPotionTotalCount(config.initialPotionCount);
		} else {
			this.setPotionTotalCount(this.getPotionTotalCount() + 1);
		}
		this.restorePlayerPotions();
		return isFirstBottle;
	}

	pickUpSword() {
		this.equipSword();
		const player = getPlayerOrThrow();
		player.anims.play("down-attack", true);
		this.attackSound.play();
		this.attackSound.on(Phaser.Sound.Events.COMPLETE, () => {
			this.stopSoundEffects();
		});
		this.setPlayerHiddenInvincible(true);
		this.setPlayerStunned(true);
		this.time.addEvent({
			delay: config.gotItemFreeze,
			callback: () => {
				this.showDialog({
					heading: "You found a sword!",
					text: `Press ${getButtonNames(this).ok} to swing.`,
				});
				this.setPlayerHiddenInvincible(false);
				this.setPlayerStunned(false);
				this.saveGame();
			},
		});
	}

	#saveLastPlayerPosition(): void {
		if (this.#cayoteTimer) {
			return;
		}
		const player = getPlayerOrThrow();
		this.#lastPlayerPosition = new Phaser.Math.Vector2(player.x, player.y);
	}

	#movePlayerToPoint(x: number, y: number) {
		const player = getPlayerOrThrow();
		player.setPosition(x, y);
		this.#saveLastPlayerPosition();
		const room = getRoomForPoint(getMap(), player.x, player.y);
		this.#moveCameraToRoom(room);
	}

	getPlayerSpeed(): number {
		const leftRightAmount = Math.abs(
			this.input.gamepad?.pad1?.leftStick.x ?? 0
		);
		const upDownAmount = Math.abs(this.input.gamepad?.pad1?.leftStick.y ?? 0);
		const amount =
			leftRightAmount > upDownAmount ? leftRightAmount : upDownAmount;
		if (amount > 0 && amount < 1) {
			return config.characterSpeed * amount;
		}
		return config.characterSpeed;
	}

	#updateSwordHitboxForAttack() {
		// Add hitbox for sword in direction of sprite
		const isRangeCardActive = isAuraActive(this.registry, "RangeCard");
		const swordWidth = isRangeCardActive
			? config.rangeCardHitBoxWidth
			: config.swordHitBoxWidth; // for down/up
		const swordHeight = isRangeCardActive
			? config.rangeCardHitBoxHeight
			: config.swordHitBoxHeight; // for down/up
		const width = (() => {
			if (
				this.#getPlayerDirection() === SpriteLeft ||
				this.#getPlayerDirection() === SpriteRight
			) {
				return swordHeight;
			}
			return swordWidth;
		})();
		const height = (() => {
			if (
				this.#getPlayerDirection() === SpriteUp ||
				this.#getPlayerDirection() === SpriteDown
			) {
				return swordHeight;
			}
			return swordWidth;
		})();

		const sword = getPhysicsSpriteOrThrow("sword");
		sword.body.setSize(width, height);

		const xOffset = (() => {
			if (this.#getPlayerDirection() === SpriteLeft) {
				return -swordHeight / 2;
			}
			if (this.#getPlayerDirection() === SpriteRight) {
				return swordHeight / 2;
			}
			return 0;
		})();
		const yOffset = (() => {
			if (this.#getPlayerDirection() === SpriteUp) {
				return -swordHeight / 2;
			}
			if (this.#getPlayerDirection() === SpriteDown) {
				return swordHeight / 2;
			}
			return 0;
		})();
		const player = getPlayerOrThrow();
		sword.setPosition(
			player.body.center.x + xOffset,
			player.body.center.y + yOffset
		);
	}

	#getPowerOffset() {
		if (["SpiritCard", "CloudCard"].includes(this.getActivePower() as string)) {
			return [0, 0];
		}
		const xOffset = (() => {
			if (this.#getPlayerDirection() === SpriteLeft) {
				return -config.powerOffsetX;
			}
			if (this.#getPlayerDirection() === SpriteRight) {
				return config.powerOffsetX;
			}
			return 0;
		})();
		const yOffset = (() => {
			if (this.#getPlayerDirection() === SpriteUp) {
				return -config.powerOffsetY;
			}
			if (this.#getPlayerDirection() === SpriteDown) {
				return config.powerOffsetY;
			}
			return 0;
		})();
		return [xOffset, yOffset];
	}

	#updatePowerHitbox() {
		if (
			this.isPlayerUsingPower() &&
			!["SpiritCard"].includes(this.getActivePower() as string)
		) {
			// We don't want to touch the power hitbox if a power is already animating.
			return;
		}

		const width = (() => {
			if (["SpiritCard"].includes(this.getActivePower() as string)) {
				return 12;
			}
			if (this.getActivePower() === "FireCard") {
				return config.firePowerHitBoxWidth;
			}
			if (this.getActivePower() === "PlantCard") {
				if (
					this.#getPlayerDirection() === SpriteLeft ||
					this.#getPlayerDirection() === SpriteRight
				) {
					return 24;
				}
				return 6;
			}
			if (
				this.#getPlayerDirection() === SpriteLeft ||
				this.#getPlayerDirection() === SpriteRight
			) {
				return 24;
			}
			return 16;
		})();
		const height = (() => {
			if (["SpiritCard"].includes(this.getActivePower() as string)) {
				return 12;
			}
			if (this.getActivePower() === "FireCard") {
				return config.firePowerHitBoxHeight;
			}
			if (this.getActivePower() === "PlantCard") {
				if (
					this.#getPlayerDirection() === SpriteUp ||
					this.#getPlayerDirection() === SpriteDown
				) {
					return 24;
				}
				return 6;
			}
			if (
				this.#getPlayerDirection() === SpriteUp ||
				this.#getPlayerDirection() === SpriteDown
			) {
				return 24;
			}
			return 16;
		})();

		const power = getPhysicsSpriteOrThrow("power");
		power.body.setSize(width, height);

		const [xOffset, yOffset] = this.#getPowerOffset();
		const player = getPlayerOrThrow();
		power.setDepth(config.powerDepth);
		if (this.#getPlayerDirection() === SpriteUp) {
			power.setDepth(config.powerDepthUp);
		}
		power.setPosition(
			player.body.center.x + xOffset,
			player.body.center.y + yOffset
		);
	}

	// This will be true once the player starts their attack flow. However, there
	// are frames of the attack where the sword does not threaten anyone. To know
	// if the sword is active, use `isPlayerSwordActive()` instead.
	isPlayerAttacking() {
		const attackSprite = getSpriteOrThrow("attack");
		return (
			attackSprite?.anims?.getName().includes("attack") &&
			attackSprite.visible === true
		);
	}

	// Similar to `isPlayerAttacking()` but that is true any time the attack flow
	// animation has started and does not consider the warmup part of the
	// animation. This function will return true only when the sword is
	// threatening damage.
	isPlayerSwordActive() {
		const attackSprite = getSpriteOrThrow("attack");
		return this.isPlayerAttacking() && attackSprite.anims.hasStarted;
	}

	#updateSwordHitBox() {
		const sword = getPhysicsSpriteOrThrow("sword");
		sword.body.debugShowBody = false;
		const power = getPhysicsSpriteOrThrow("power");
		power.body.debugShowBody = false;
		sword.body.debugShowVelocity = false;
		power.body.debugShowVelocity = false;
		sword.setVelocity(0);

		// We update the sword/power hitbox on every frame even when not in use to
		// make sure it stays in position relative to the player; otherwise the
		// hitbox appears briefly at its old location.
		if (!this.isPlayerSwordActive() && !this.isPlayerUsingPower()) {
			sword.setVisible(false);
			power.setVisible(false);
			this.#updateSwordHitboxForAttack();
			this.#updatePowerHitbox();
			return;
		}

		if (this.isPlayerSwordActive()) {
			sword.body.debugShowBody = true;
			sword.body.debugShowVelocity = true;
			return;
		}
		if (this.isPlayerUsingPower()) {
			power.body.debugShowBody = true;
			power.body.debugShowVelocity = true;
			return;
		}
	}

	#updatePlayerDoorHitBox() {
		const playerDoorHitbox = getPhysicsSpriteOrThrow("playerDoorHitbox");
		const width = (() => {
			if (
				this.#getPlayerDirection() === SpriteLeft ||
				this.#getPlayerDirection() === SpriteRight
			) {
				return config.playerDoorHitBoxHeight;
			}
			return config.playerDoorHitBoxWidth;
		})();
		const height = (() => {
			if (
				this.#getPlayerDirection() === SpriteUp ||
				this.#getPlayerDirection() === SpriteDown
			) {
				return config.playerDoorHitBoxHeight;
			}
			return config.playerDoorHitBoxWidth;
		})();

		playerDoorHitbox.body.setSize(width, height);

		const xOffset = (() => {
			if (this.#getPlayerDirection() === SpriteLeft) {
				return -width / 2;
			}
			if (this.#getPlayerDirection() === SpriteRight) {
				return width / 2;
			}
			return 0;
		})();
		const yOffset = (() => {
			if (this.#getPlayerDirection() === SpriteUp) {
				return -height / 2;
			}
			if (this.#getPlayerDirection() === SpriteDown) {
				return height / 2;
			}
			return 0;
		})();

		const player = getPlayerOrThrow();
		playerDoorHitbox.setPosition(
			player.body.center.x + xOffset,
			player.body.center.y + yOffset
		);
	}

	#updatePlayerDamageHitBox() {
		const playerDamageHitbox = getPhysicsSpriteOrThrow("playerDamageHitbox");
		const player = getPlayerOrThrow();

		playerDamageHitbox.body.setSize(
			config.playerDamageHitBoxWidth,
			config.playerDamageHitBoxHeight
		);

		// Position damage hitbox centered on player
		playerDamageHitbox.setPosition(
			player.body.center.x,
			player.body.center.y +
				config.playerDamageHitBoxOffsetY -
				config.playerHitBoxOffsetY
		);
	}

	#createHitPoints() {
		if (
			getDataFromRegistry(this.registry, "playerTotalHitPoints") === undefined
		) {
			saveDataToRegistry(
				this.registry,
				"playerTotalHitPoints",
				config.playerInitialTotalHitPoints
			);
		}
		if (getDataFromRegistry(this.registry, "playerHitPoints") === undefined) {
			this.setPlayerHitPoints(config.playerInitialHitPoints);
		}
	}

	#createOverlay() {
		this.scene.launch("Overlay", { enemyManager: this.enemyManager });
	}

	preload() {
		this.attackSound = this.sound.add("attack", { loop: false, volume: 0.5 });
		this.windSound = this.sound.add("wind", { loop: false, volume: 0.8 });
		this.saveSound = this.sound.add("fire", {
			loop: false,
			volume: 0.8,
		});
		this.walkSound = this.sound.add("walk", {
			loop: false,
			rate: 1.6,
			volume: 0.8,
		});
		this.iceSound = this.sound.add("ice", { loop: false, volume: 0.5 });
		this.holyLoopSound = this.sound.add("holy-loop", {
			loop: true,
			volume: 0.9,
		});
		this.appearSound = this.sound.add("holy", { loop: false, volume: 0.9 });
		this.rockDestroySound = this.sound.add("rock-destroy", {
			loop: false,
			volume: 0.5,
		});
		this.freezeSound = this.sound.add("freeze", { loop: false, volume: 0.5 });
		this.plantSound = this.sound.add("plant", { loop: false, volume: 0.5 });
		this.healSound = this.sound.add("heal", { loop: false, volume: 0.9 });
		this.hitSound = this.sound.add("hit", { loop: false, volume: 0.5 });
		this.destroySound = this.sound.add("destroy", { loop: false, volume: 0.5 });

		const anims = this.anims;
		anims.create({
			key: "appear",
			frames: anims.generateFrameNumbers("character_appear"),
			frameRate: 20,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "use-potion-charge",
			frames: anims.generateFrameNumbers("healing-1", {
				frames: [10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 1, 2, 3, 4, 5],
			}),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "use-potion",
			frames: anims.generateFrameNumbers("healing-2", { start: 11, end: 0 }),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "player-hit",
			frames: anims.generateFrameNumbers("player-hit", { start: 2 }),
			frameRate: 20,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "white_fire_circle",
			frames: anims.generateFrameNumbers("white_fire_circle"),
			frameRate: 35,
			repeat: 2,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "explode",
			frames: anims.generateFrameNumbers("monster_explode1"),
			frameRate: 20,
		});
		anims.create({
			key: "light-lantern",
			frames: anims.generateFrameNumbers("light-lantern"),
			frameRate: 24,
		});

		anims.create({
			key: "idle-down",
			frames: anims.generateFrameNames("character", {
				prefix: "idle-down-",
				suffix: ".png",
				end: 4,
			}),
			frameRate: 7,
			repeat: -1,
		});
		anims.create({
			key: "idle-up",
			frames: anims.generateFrameNames("character", {
				prefix: "idle-up-",
				suffix: ".png",
				end: 4,
			}),
			frameRate: 7,
			repeat: -1,
		});
		anims.create({
			key: "idle-left",
			frames: anims.generateFrameNames("character", {
				prefix: "idle-left-",
				suffix: ".png",
				end: 4,
			}),
			frameRate: 7,
			repeat: -1,
		});

		anims.create({
			key: "down-walk",
			frames: anims.generateFrameNames("character", {
				prefix: "run-down-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 14,
			repeat: -1,
		});
		anims.create({
			key: "up-walk",
			frames: anims.generateFrameNames("character", {
				prefix: "run-up-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 14,
			repeat: -1,
		});
		anims.create({
			key: "left-walk",
			frames: anims.generateFrameNames("character", {
				prefix: "run-left-",
				suffix: ".png",
				end: 7,
			}),
			frameRate: 14,
			repeat: -1,
		});

		anims.create({
			key: "down-attack",
			frames: anims.generateFrameNames("character", {
				prefix: "sword-down-",
				suffix: ".png",
				end: 9,
			}),
			frameRate: config.attackFrameRate,
			repeat: 0,
			delay: config.attackDelay,
			showBeforeDelay: true,
		});
		anims.create({
			key: "right-attack",
			frames: anims.generateFrameNames("character", {
				prefix: "sword-right-",
				suffix: ".png",
				end: 9,
			}),
			frameRate: config.attackFrameRate,
			repeat: 0,
			delay: config.attackDelay,
			showBeforeDelay: true,
		});
		anims.create({
			key: "up-attack",
			frames: anims.generateFrameNames("character", {
				prefix: "sword-up-",
				suffix: ".png",
				end: 9,
			}),
			frameRate: config.attackFrameRate,
			repeat: 0,
			delay: config.attackDelay,
			showBeforeDelay: true,
		});
		anims.create({
			key: "left-attack",
			frames: anims.generateFrameNames("character", {
				prefix: "sword-left-",
				suffix: ".png",
				end: 9,
			}),
			frameRate: config.attackFrameRate,
			repeat: 0,
			delay: config.attackDelay,
			showBeforeDelay: true,
		});

		const upDashFrames = anims.generateFrameNames("character-dash", {
			prefix: "Dash Back Sprite No Shadow-",
			suffix: ".png",
			end: 3,
		});
		anims.create({
			key: "up-dash-start",
			frames: upDashFrames.slice().reverse(),
			frameRate: config.dashFrameRate,
		});
		anims.create({
			key: "up-dash-end",
			frames: upDashFrames,
			frameRate: config.dashFrameRate,
		});
		const downDashFrames = anims.generateFrameNames("character-dash", {
			prefix: "Dash Front Sprite No Shadow-",
			suffix: ".png",
			end: 3,
		});
		anims.create({
			key: "down-dash-start",
			frames: downDashFrames.slice().reverse(),
			frameRate: config.dashFrameRate,
		});
		anims.create({
			key: "down-dash-end",
			frames: downDashFrames,
			frameRate: config.dashFrameRate,
		});
		const sideDashFrames = anims.generateFrameNames("character-dash", {
			prefix: "Dash Side Sprite No Shadow-",
			suffix: ".png",
			end: 3,
		});
		anims.create({
			key: "side-dash-start",
			frames: sideDashFrames.slice().reverse(),
			frameRate: config.dashFrameRate,
		});
		anims.create({
			key: "side-dash-end",
			frames: sideDashFrames,
			frameRate: config.dashFrameRate,
		});

		anims.create({
			key: "plant-power-right",
			frames: anims.generateFrameNumbers("plant-power"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
			repeat: config.plantCardAnimationRepeat,
		});
		anims.create({
			key: "ice-power-right",
			frames: anims.generateFrameNumbers("ice-power"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "fire-power-right",
			frames: anims.generateFrameNumbers("fire-power"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "cloud-power",
			frames: anims.generateFrameNumbers("cloud-power"),
			frameRate: 55,
			showOnStart: true,
			hideOnComplete: true,
		});
		anims.create({
			key: "spirit-power",
			frames: anims.generateFrameNumbers("spirit-power"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
			repeat: -1,
		});
		anims.create({
			key: "wind-power-right",
			frames: anims.generateFrameNumbers("wind-power"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
	}

	#getInitialPlayerCoordinates(
		saveData: SaveData | undefined
	): Phaser.Types.Math.Vector2Like {
		const spawnPoint = this.#getSpawnPoint();
		const tempSpawnPoint = this.#getTempSpawnPoint();
		if (tempSpawnPoint) {
			return tempSpawnPoint;
		}
		if (saveData) {
			const map = MapComponent.get("map");
			if (!map) {
				throw new Error("Cannot create layers without map");
			}
			const savedPoint = getPlayerCoordinates(saveData, map);
			if (savedPoint) {
				return savedPoint;
			}
		}
		return spawnPoint;
	}

	#getTempSpawnPoint(): undefined | { x: number; y: number } {
		const tempSpawnPoint = getMap().findObject(
			"MetaObjects",
			(obj) => obj.name === MapMetaKeys.TempStartPoint
		);
		if (!tempSpawnPoint?.x || !tempSpawnPoint.y) {
			return undefined;
		}
		return {
			x: tempSpawnPoint?.x,
			y: tempSpawnPoint?.y,
		};
	}

	#getSpawnPoint(): Phaser.Types.Math.Vector2Like {
		const spawnPoint = getMap().findObject(
			"MetaObjects",
			(obj) => obj.name === MapMetaKeys.StartPoint
		);
		if (!spawnPoint?.x || !spawnPoint.y) {
			throw new Error("No spawn point found on map");
		}
		return {
			x: spawnPoint?.x,
			y: spawnPoint?.y,
		};
	}

	#createPlayerAt(x: number, y: number): void {
		const player = this.physics.add.sprite(
			x,
			y,
			"character",
			"idle-down-0.png"
		);
		player.setDataEnabled();
		player.setDebugBodyColor(0x00ff00);
		player.setDepth(config.playerDepth);
		PhysicsSpriteComponent.set("player", player);
		this.#playerSensor?.destroy();
		this.#playerSensor = new Sensor(player);
		this.#playerSensor.setDimensions(20, 5);

		const playerDoorHitbox = this.physics.add.sprite(
			x,
			y,
			"character",
			"idle-down-0.png"
		);
		playerDoorHitbox.setVisible(false);
		playerDoorHitbox.setDebugBodyColor(0x055ff0);
		playerDoorHitbox.setDepth(config.swordDepth);
		playerDoorHitbox.setPushable(false);
		playerDoorHitbox.setSize(
			config.playerDoorHitBoxWidth,
			config.playerDoorHitBoxHeight
		);
		PhysicsSpriteComponent.set("playerDoorHitbox", playerDoorHitbox);

		const playerDamageHitbox = this.physics.add.sprite(
			x,
			y,
			"character",
			"idle-down-0.png"
		);
		playerDamageHitbox.setVisible(false);
		playerDamageHitbox.setDebugBodyColor(0xff00ff);
		playerDamageHitbox.setDepth(config.swordDepth);
		playerDamageHitbox.setPushable(false);
		playerDamageHitbox.setSize(
			config.playerDamageHitBoxWidth,
			config.playerDamageHitBoxHeight
		);
		PhysicsSpriteComponent.set("playerDamageHitbox", playerDamageHitbox);

		this.setPlayerHitPoints(config.playerInitialHitPoints);

		const sword = this.physics.add.sprite(player.x, player.y, "wind-power", 4);
		sword.setDataEnabled();
		sword.setDebugBodyColor(0x00fff0);
		sword.setDepth(config.swordDepth);
		sword.setPushable(false);
		PhysicsSpriteComponent.set("sword", sword);

		const attackSprite = this.add.sprite(
			player.body.center.x,
			player.body.center.y,
			"character",
			"sword-up-0.png"
		);
		attackSprite.setDepth(config.swordDepth);
		attackSprite.setVisible(false);
		SpriteComponent.set("attack", attackSprite);

		const dashSprite = this.add.sprite(
			player.body.center.x,
			player.body.center.y,
			"character-dash",
			"Dash Side Sprite No Shadow-0.png"
		);
		dashSprite.setDepth(config.swordDepth);
		dashSprite.setVisible(false);
		SpriteComponent.set("dash", dashSprite);

		const power = this.physics.add.sprite(player.x, player.y, "wind-power", 4);
		power.setDebugBodyColor(0x00fff0);
		power.setDepth(config.powerDepth);
		PhysicsSpriteComponent.set("power", power);

		this.#updateSwordHitBox();

		player.setCollideWorldBounds(true);
		this.resetPlayerHitBox();
		this.makePlayerAppear();
	}

	makePlayerAppear() {
		InvinciblePlayerEffect.set("appearing", true);
		this.setPlayerStunned(true);
		const player = getPlayerOrThrow();
		player.setVisible(false);
		const effect = this.add.sprite(
			player.body.center.x + player.body.width / 2,
			player.body.center.y + player.body.height / 2,
			"white_fire_circle",
			0
		);
		effect.setOrigin(0.5, 0.5);
		effect.setDepth(config.effectDepth);
		effect.anims.play("white_fire_circle", true);
		effect.anims.chain("appear");
		this.holyLoopSound.play();
		effect.on(Phaser.Animations.Events.ANIMATION_UPDATE, () => {
			const name = effect.anims.getName();
			const progress = effect.anims.getProgress();
			if (name === "appear" && progress > 0.8) {
				this.setPlayerStunned(false);
				player.setVisible(true);
				// The player will remain invincible until they move. See finishPlayerAppear()
			}
		});
		effect.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			const name = effect.anims.getName();
			if (name === "white_fire_circle") {
				this.holyLoopSound.stop();
				this.appearSound.play();
			}
			if (name === "appear") {
				effect.destroy();
			}
		});
	}

	addEnemyToEnemyManager(monster: BaseMonster, point: { id: number }) {
		monster.mapSpawnPointId = point.id;
		this.enemyManager.enemies.add(monster);
		monster.once(Events.MonsterDefeated, () => {
			this.enemyManager.enemies.remove(monster, true);
		});
	}

	createEnemiesInRoom() {
		const activeRoom = getActiveRoom();
		this.spawnPoints.forEach((point) => {
			if (point.x === undefined || point.y === undefined || !activeRoom) {
				return;
			}
			const isEnemyInRoom = isPointInRoom(point.x, point.y, activeRoom);
			if (!isEnemyInRoom) {
				return;
			}

			const enemyType = point.name;

			if (!this.monsterCreator.shouldMonsterRespawn(enemyType)) {
				return;
			}
			const monster = this.monsterCreator.createMonster(
				enemyType,
				{
					x: point.x,
					y: point.y,
				},
				getPropertiesFromPoint(point)
			);

			// If this was the last monster in the room, show all hidden items.
			monster.once(Events.MonsterDefeated, () => {
				// Note that because of the timing of this event, the destroyed monster
				// will still be in the room when this runs.
				const areAnyMonstersInRoom = areMonstersInRoom(this.enemyManager, [
					monster,
				]);
				if (!areAnyMonstersInRoom) {
					this.showAllHiddenItemsInRoom();
					this.#unlockDoorsInRoom();
				}
			});
			this.addEnemyToEnemyManager(monster, point);

			this.spawnPoints = this.spawnPoints.filter((pointB) => pointB !== point);
		});

		// It seems that we may need to do this again when enemies changes?
		this.physics.add.collider(this.createdDoors, this.enemyManager.enemies);
	}

	addPotionVialAt(x: number, y: number) {
		const potionVial = this.physics.add.sprite(x, y, "icons4", 34);
		const player = getPlayerOrThrow();
		this.physics.add.overlap(player, potionVial, () => {
			this.pickUpPotionVial();
			potionVial.destroy();
		});
		this.time.addEvent({
			delay: config.droppedItemLifetime / 2,
			callback: () => {
				potionVial?.setAlpha(0.4);
			},
		});
		this.time.addEvent({
			delay: config.droppedItemLifetime,
			callback: () => {
				potionVial?.destroy();
			},
		});
	}

	playerHitEnemy(
		enemy: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): void {
		// If the player is not in the attack animation, do nothing. Also do
		// nothing if the player is in the warmup for the attack or the cooldown.
		if (this.isPlayerSwordActive()) {
			let damage = config.normalSwordDamage;
			if (isAuraActive(this.registry, "SwordCard")) {
				// Note: bosses will not take quite this much extra damage. See
				// config.maxBossDamageTakenPerHit.
				damage = config.swordCardDamage;
			}
			this.sendHitToEnemy(enemy, damage);
		}
		if (this.isPlayerUsingPower() && this.getActivePower() === "WindCard") {
			this.pushEnemy(enemy);
		}
		if (this.isPlayerUsingPower() && this.getActivePower() === "IceCard") {
			this.freezeEnemy(enemy);
		}
		if (this.isPlayerUsingPower() && this.getActivePower() === "PlantCard") {
			this.pullEnemy(enemy);
		}
		if (this.isPlayerUsingPower() && this.getActivePower() === "FireCard") {
			this.sendHitToEnemy(enemy, 1);
			this.#endPowerUse();
			makeFireExplosion(this, enemy.body.center);
		}
	}

	freezeEnemy(enemy: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		if (
			enemy.data.get(DataKeys.Hittable) &&
			enemy.data.get(DataKeys.Freezable)
		) {
			this.freezeSound.play();
			enemy.emit(Events.MonsterStun, true);
			enemy.setTint(0x0000ff);
			this.time.addEvent({
				delay: config.iceCardFrozenTime,
				callback: () => {
					enemy?.emit(Events.MonsterStun, false);
					enemy?.clearTint();
				},
			});
		}
	}

	pushEnemy(enemy: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		if (enemy.data.get(DataKeys.Pushable) === true) {
			// We can't use MonsterStun event here because it is too slow.
			enemy.data.set(DataKeys.Stunned, true);
			knockBack(
				this,
				enemy.body,
				config.enemyKnockbackTime,
				config.enemyKnockBackSpeed,
				this.#getPlayerDirection(),
				() => {
					enemy?.data?.set(DataKeys.Stunned, false);
				}
			);
		}
	}

	pullEnemy(enemy: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		if (enemy.data.get(DataKeys.Hittable) !== true) {
			return;
		}
		if (enemy.data.get(DataKeys.IsPlantCardGrappleActive)) {
			return;
		}
		// We can't use MonsterStun event here because it is too slow.
		enemy.data.set(DataKeys.Stunned, true);
		enemy.body.stop();
		enemy.data.set(DataKeys.IsPlantCardGrappleActive, true);

		const player = getPlayerOrThrow();
		this.physics.moveToObject(enemy, player, config.plantCardVelocity);
		const power = getPhysicsSpriteOrThrow("power");
		power.body.stop();
	}

	sendHitToEnemy(
		enemy: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		damage: number
	) {
		if (enemy.data.get(DataKeys.Hittable) !== true) {
			return;
		}
		this.cameras.main.shake(200, 0.004);
		vibrate(this, 1, 200);
		enemy.emit(Events.MonsterHit, damage);

		// Knock the player back a bit when they hit an enemy.
		if (this.#isPlayerOnPlatform()) {
			return;
		}
		const player = getPlayerOrThrow();
		knockBack(
			this,
			player.body,
			config.postHitEnemyKnockback,
			config.playerKnockBackSpeed,
			invertSpriteDirection(this.#getPlayerDirection()),
			() => {}
		);
	}

	gameOver() {
		if (!this.scene.isActive()) {
			return;
		}
		this.isGameOver = true;
		const player = getPlayerOrThrow();
		this.tweens.add({ targets: player, duration: 800, alpha: 0 });
		this.sound.stopAll();
		this.cameras.main.fadeOut(1000, 0, 0, 0, (_: unknown, progress: number) => {
			if (progress === 1) {
				this.scene.stop();
				this.scene.get("Overlay")?.scene.stop();
				this.scene.start("GameOver");
			}
		});
	}

	hitStopForHurtPlayer() {
		this.scene.pause();
		// This cannot use the built-in timer class because it's been paused so we
		// have to use setTimeout.
		setTimeout(() => {
			this.scene.resume();
		}, config.playerHitStopTime);
	}

	playEffectForHurtPlayer() {
		const player = getPlayerOrThrow();
		const effect = this.add.sprite(
			player.body.center.x,
			player.body.center.y - 5,
			"player-hit",
			2
		);
		effect.setDepth(config.effectDepth);
		effect.setAlpha(0.9);
		effect.anims.play("player-hit", true);
		effect.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect.destroy();
		});
		MainEvents.on(Events.PlayerPositionChanged, () => {
			if (effect?.active) {
				effect.setPosition(player.body.center.x, player.body.center.y - 5);
			}
		});
	}

	showParticlesForHurtPlayer() {
		const player = getPlayerOrThrow();
		const emitter = this.add.particles(
			player.body.center.x,
			player.body.center.y - 5,
			"player-hit",
			{
				frame: 1,
				lifespan: 800,
				speed: { min: 40, max: 80 },
				scale: { start: 0.7, end: 0 },
				alpha: 0.8,
				emitting: false,
			}
		);
		emitter.explode(10);
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			emitter?.destroy();
		});
	}

	doCameraEffectsForHurtPlayer() {
		this.cameras.main.shake(
			config.postHitCameraShakeDelay,
			config.postHitCameraShakeIntensity
		);
		this.playEffectForHurtPlayer();
		this.showParticlesForHurtPlayer();
		this.hitStopForHurtPlayer();
		vibrate(this, 2, 300);
	}

	enemyHitPlayer(args: {
		source: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | undefined;
		damage: number;
	}): void {
		if (
			this.isPlayerBeingHit() ||
			this.isPlayerInvincible() ||
			this.isPlayerHiddenInvincible()
		) {
			return;
		}
		if (this.#shieldBubble) {
			this.#popShieldBubble();
			return;
		}
		this.hitSound.play();
		this.#restartShieldRecharge();

		InvinciblePlayerEffect.set("beingHit", true);
		this.enemyCollider.active = false;
		this.setPlayerHitPoints(this.getPlayerHitPoints() - (args?.damage ?? 1));
		this.heartCardTimer?.remove();
		this.heartCardTimer = undefined;

		this.doCameraEffectsForHurtPlayer();

		if (this.getPlayerHitPoints() <= 0) {
			return;
		}

		if (args.source && isAuraActive(this.registry, "HurtCard")) {
			this.sendHitToEnemy(args.source, 1);
		}

		this.time.addEvent({
			delay: config.postHitInvincibilityTime,
			callback: () => {
				if (this.getPlayerHitPoints() > 0) {
					this.setPlayerBeingHit(false);
					this.enemyCollider.active = true;
				}
			},
		});
		this.time.addEvent({
			delay: config.postHitInvincibilityTime,
			callback: () => {
				if (this.getPlayerHitPoints() > 0) {
					InvinciblePlayerEffect.set("beingHit", false);
				}
			},
		});

		const isMountainCardActive = isAuraActive(this.registry, "MountainCard");
		this.setPlayerStunned(true);
		const player = getPlayerOrThrow();
		player.data.set(DataKeys.IsBeingKnockedBack, true);
		knockBack(
			this,
			player.body,
			isMountainCardActive
				? config.mountainCardPostHitPlayerKnockback
				: config.postHitPlayerKnockback,
			config.playerKnockBackSpeed,
			invertSpriteDirection(this.#getPlayerDirection()),
			() => {
				this.setPlayerStunned(false);
				player.data.set(DataKeys.IsBeingKnockedBack, false);
			}
		);

		this.setPlayerBeingHit(true);
	}

	getTimeSinceLastAttack(): number {
		return this.time.now - this.lastAttackedAt;
	}

	getTimeSinceLastPower(): number {
		return this.time.now - this.lastPowerAt;
	}

	#canPlayerHeal(): boolean {
		return (
			this.getPlayerHitPoints() > 0 &&
			!this.isPlayerFrozen() &&
			!this.isPlayerStunned() &&
			!this.isPlayerAttacking() &&
			!this.isPlayerUsingPower()
		);
	}

	canPlayerAttack(): boolean {
		return (
			this.getPlayerHitPoints() > 0 &&
			this.doesPlayerHaveSword() &&
			!this.isPlayerFrozen() &&
			!this.#isPressingHeal() &&
			!this.isPlayerFalling() &&
			!this.isPlayerStunned() &&
			!this.isPlayerAttacking() &&
			this.getTimeSinceLastAttack() > config.postAttackCooldown &&
			!this.isPlayerUsingPower()
		);
	}

	getPotionTotalCount(): number {
		return getDataFromRegistry(this.registry, "potionTotalCount") ?? 0;
	}

	setPotionTotalCount(count: number) {
		saveDataToRegistry(this.registry, "potionTotalCount", count);
	}

	getPotionCount(): number {
		return getDataFromRegistry(this.registry, "potionCount") ?? 0;
	}

	setPotionCount(count: number) {
		saveDataToRegistry(this.registry, "potionCount", count);
	}

	equipSword(): void {
		saveDataToRegistry(this.registry, "hasSword", true);
	}

	equipAura(card: Auras): void {
		addFoundAura(this.registry, card);
		if (
			getActiveAuras(this.registry).length < getMaxActiveAuras(this.registry)
		) {
			activateAura(this.registry, card);
		}
		MainEvents.emit(Events.AuraEquipped);
	}

	equipPower(power: Powers): void {
		addFoundPower(this.registry, power);
		this.setActivePower(power);
		MainEvents.emit(Events.PowerEquipped);
	}

	canPlayerUsePower(): boolean {
		const postPowerCooldown = isAuraActive(this.registry, "ClockCard")
			? config.clockCardCooldown
			: config.postPowerCooldown;
		return (
			this.getPlayerHitPoints() > 0 &&
			!this.isPlayerFrozen() &&
			!this.#isPressingHeal() &&
			!this.isPlayerFalling() &&
			!this.isPlayerStunned() &&
			!this.isPlayerAttacking() &&
			this.getTimeSinceLastPower() > postPowerCooldown &&
			!this.isPlayerUsingPower()
		);
	}

	doesPlayerHaveSword(): boolean {
		return getDataFromRegistry(this.registry, "hasSword") === true;
	}

	setPlayerFrozen(setting: boolean) {
		const player = getPlayerOrThrow();
		player.data?.set("freezePlayer", setting);
		if (setting === true) {
			this.freezeSound.play();
			player.body.stop();
			player.stop();
		}
	}

	setPlayerStunned(setting: boolean) {
		const player = getPlayerOrThrow();
		player.data?.set("stunPlayer", setting);
		player.body.setVelocity(0);
	}

	setPlayerConfused(setting: boolean) {
		const player = getPlayerOrThrow();
		player.data?.set("confusedPlayer", setting);
	}

	// Same as setPlayerInvincible but there will be no visual cue. Useful for
	// times when the player should just not be able to take damage like a "got
	// powerup" period.
	setPlayerHiddenInvincible(setting: boolean) {
		InvinciblePlayerEffect.set("invinciblePlayerHidden", setting);
	}

	isPlayerInvincible(): boolean {
		if (this.isPlayerUsingPower() && this.getActivePower() === "SpiritCard") {
			return true;
		}
		if (
			InvinciblePlayerEffect.get("shielded") ||
			InvinciblePlayerEffect.get("cheat") ||
			InvinciblePlayerEffect.get("appearing") ||
			InvinciblePlayerEffect.get("respawning") ||
			InvinciblePlayerEffect.get("beingHit")
		) {
			return true;
		}
		return false;
	}

	isPlayerHiddenInvincible(): boolean {
		return InvinciblePlayerEffect.get("invinciblePlayerHidden") ?? false;
	}

	isPlayerFrozen(): boolean {
		const player = getPlayerOrThrow();
		return player.data.get("freezePlayer") === true;
	}

	isPlayerFalling(): boolean {
		const player = getPlayerOrThrow();
		return player.data.get(DataKeys.IsFalling) === true;
	}

	isPlayerStunned(): boolean {
		const player = getPlayerOrThrow();
		return player.data.get("stunPlayer") === true;
	}

	isPlayerConfused(): boolean {
		const player = getPlayerOrThrow();
		return player.data.get("confusedPlayer") === true;
	}

	cacheTilesInRoom(): void {
		const activeRoom = getActiveRoom();
		if (!activeRoom) {
			this.cachedTilesInRoom = [];
			return;
		}
		this.cachedTilesInRoom = getTilesInRoom(getMap(), activeRoom);
	}

	getCachedTilesInRoom(): Phaser.Tilemaps.Tile[] {
		return this.cachedTilesInRoom ?? [];
	}

	isPlayerOnIce(): boolean {
		if (!getActiveRoom()) {
			return false;
		}
		const iceTiles = this.getCachedTilesInRoom().filter((tile) => {
			return isTileWithPropertiesObject(tile) && tile.properties.isIce;
		});
		if (iceTiles.length < 2) {
			return false;
		}
		const player = getPlayerOrThrow();
		return this.physics.overlapTiles(player, iceTiles);
	}

	isPlayerBeingHit(): boolean {
		const player = getPlayerOrThrow();
		return player.data?.get("playerGotHit");
	}

	setPlayerBeingHit(setting: boolean): void {
		const player = getPlayerOrThrow();
		player.data?.set("playerGotHit", setting);
	}

	isPlayerUsingPower(): boolean {
		return PowerInUse.size > 0;
	}

	getActivePower(): Powers | undefined {
		return getDataFromRegistry(this.registry, "activePower");
	}

	setActivePower(power: Powers): void {
		saveDataToRegistry(this.registry, "activePower", power);
	}

	playPowerSound() {
		switch (this.getActivePower()) {
			case "WindCard":
				this.windSound.play();
				break;
			case "IceCard":
				this.iceSound.play();
				break;
			case "PlantCard":
				this.plantSound.play();
				break;
			case "CloudCard":
				this.windSound.play();
				break;
			case "FireCard":
				this.sound.play("fire");
				break;
			case "SpiritCard":
				this.sound.play("spirit");
				break;
		}
	}

	playSpiritPowerAnimation() {
		const power = getPhysicsSpriteOrThrow("power");
		power.anims.play("spirit-power", true);
		power.setAlpha(0.5);
		const endAnimation = this.tweens.add({
			delay: config.spiritPowerTime - 1000,
			targets: power,
			alpha: 0,
			duration: 200,
			repeat: -1,
			yoyo: true,
		});
		this.time.addEvent({
			delay: config.spiritPowerTime,
			callback: () => {
				endAnimation.stop();
				this.sound.stopByKey("spirit");
				this.#endPowerUse();
			},
		});
	}

	#endPowerUse(): void {
		if (PowerInUse.size < 1) {
			return;
		}
		// We have to start the explosion animation here because the fire power
		// needs to still be active to trigger it.
		this.#endFireballAnimation();
		const player = getPlayerOrThrow();
		player.setVelocity(0, 0);
		// We have to clear the PowerInUse here because when we stop the animation
		// it might trigger another call to endPowerUse.
		PowerInUse.clear();
		const power = getPhysicsSpriteOrThrow("power");
		power.anims.stop();
		power.anims.complete();
		power.setAlpha(1);
		power.setVisible(false);
		power.setVelocity(0);
		power.setFlipX(false);
		this.#clearPlantCardLine();
		this.#endDashAnimation();
	}

	#endFireballAnimation(): void {
		if (!PowerInUse.get("FireCard")) {
			return;
		}
		const power = getPhysicsSpriteOrThrow("power");
		power.setVelocity(0, 0);
		power.anims.stop();
		power.setVisible(false);
		makeFireExplosion(this, power.body.center);
	}

	#clearPlantCardLine(): void {
		this.plantCardSegments.forEach((segment) => {
			segment.destroy();
		});
		this.plantCardSegments = [];
	}

	#drawPlantCardLine(target: Phaser.Math.Vector2): void {
		// Make the sprite that marks the end of the line invisible. We only want
		// to see the line itself.
		const power = getPhysicsSpriteOrThrow("power");
		power.setAlpha(0);

		// Remove the last line.
		this.#clearPlantCardLine();

		// Draw the line of sprites between the current position of the end of the
		// line and the player.
		const player = getPlayerOrThrow();
		const xOffset = (() => {
			switch (this.#getPlayerDirection()) {
				case SpriteLeft:
					return -player.width / 2;
				case SpriteRight:
					return player.width / 2;
				default:
					return 0;
			}
		})();
		const yOffset = (() => {
			switch (this.#getPlayerDirection()) {
				case SpriteUp:
					return -player.height / 2;
				case SpriteDown:
					return player.height / 2;
				default:
					return 0;
			}
		})();
		const start = new Phaser.Math.Vector2(
			player.body.center.x + xOffset,
			player.body.center.y + yOffset
		);
		const vineLength = Phaser.Math.Distance.Between(
			start.x,
			start.y,
			target.x,
			target.y
		);
		const segmentSize = 8;
		const numSegments = Math.floor(vineLength / segmentSize);
		const deltaX = Math.abs(target.x - start.x);
		const deltaY = Math.abs(target.y - start.y);
		const vineDirection = deltaX > deltaY ? "horizontal" : "vertical";

		for (let i = 0; i < numSegments; i++) {
			let segmentX, segmentY;

			if (vineDirection === "horizontal") {
				segmentX = start.x + i * segmentSize * (target.x > start.x ? 1 : -1);
				segmentY = start.y;
			} else {
				segmentX = start.x;
				segmentY = start.y + i * segmentSize * (target.y > start.y ? 1 : -1);
			}

			const segment = this.add.image(segmentX, segmentY, "plant-power");
			if (vineDirection === "vertical") {
				segment.setRotation(Phaser.Math.DegToRad(90));
			}
			this.plantCardSegments.push(segment);
		}
	}

	#playDashAnimation(): void {
		const player = getPlayerOrThrow();
		const dashSprite = getSpriteOrThrow("dash");
		DashingComponent.set("player", true);
		dashSprite.setVisible(true);
		dashSprite.setPosition(player.body.center.x, player.body.center.y);
		dashSprite.setFlipX(false);
		player.setVisible(false);
		switch (this.#getPlayerDirection()) {
			case SpriteUp:
				dashSprite.play("up-dash-start", true);
				break;
			case SpriteRight:
				dashSprite.play("side-dash-start", true);
				break;
			case SpriteDown:
				dashSprite.play("down-dash-start", true);
				break;
			case SpriteLeft:
				dashSprite.play("side-dash-start", true);
				dashSprite.setFlipX(true);
				break;
		}
	}

	#endDashAnimation(): void {
		if (!DashingComponent.get("player")) {
			return;
		}
		const player = getPlayerOrThrow();
		const dashSprite = getSpriteOrThrow("dash");
		switch (this.#getPlayerDirection()) {
			case SpriteUp:
				dashSprite.play("up-dash-end", true);
				break;
			case SpriteRight:
				dashSprite.play("side-dash-end", true);
				break;
			case SpriteDown:
				dashSprite.play("down-dash-end", true);
				break;
			case SpriteLeft:
				dashSprite.play("side-dash-end", true);
				dashSprite.setFlipX(true);
				break;
		}
		dashSprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			dashSprite.setVisible(false);
			player.setVisible(true);
			DashingComponent.delete("player");
		});
	}

	playPowerAnimation(): void {
		this.lastPowerAt = this.time.now;
		const power = getPhysicsSpriteOrThrow("power");
		power.setVelocity(0);
		power.setFlipX(false);
		power.setAlpha(1);
		const activePower = this.getActivePower();
		if (!activePower) {
			return;
		}
		const player = getPlayerOrThrow();
		switch (this.#getPlayerDirection()) {
			case SpriteUp:
				switch (activePower) {
					case "PlantCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.setVelocity(0, -config.plantCardVelocity);
						power.anims.play("plant-power-right", true);
						power.setFlipX(true);
						break;
					case "CloudCard":
						power.anims.play("cloud-power", true);
						player.setVelocity(0, -config.cloudCardSpeed);
						this.#playDashAnimation();
						break;
					case "SpiritCard":
						this.playSpiritPowerAnimation();
						break;
					case "FireCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.setVelocity(0, -config.firePowerVelocity);
						power.anims.play("fire-power-right", true);
						power.setFlipX(true);
						break;
					case "IceCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.setVelocity(0, -config.icePowerVelocity);
						power.anims.play("ice-power-right", true);
						power.setFlipX(true);
						break;
					case "WindCard":
						power.setRotation(Phaser.Math.DegToRad(-90));
						power.anims.play("wind-power-right", true);
						break;
				}
				break;
			case SpriteRight:
				power.setRotation(Phaser.Math.DegToRad(0));
				switch (this.getActivePower()) {
					case "PlantCard":
						power.setVelocity(config.plantCardVelocity, 0);
						power.anims.play("plant-power-right", true);
						break;
					case "CloudCard":
						power.anims.play("cloud-power", true);
						player.setVelocity(config.cloudCardSpeed, 0);
						this.#playDashAnimation();
						break;
					case "SpiritCard":
						this.playSpiritPowerAnimation();
						break;
					case "FireCard":
						power.setVelocity(config.firePowerVelocity, 0);
						power.anims.play("fire-power-right", true);
						break;
					case "IceCard":
						power.setVelocity(config.icePowerVelocity, 0);
						power.anims.play("ice-power-right", true);
						break;
					case "WindCard":
						power.anims.play("wind-power-right", true);
						break;
				}
				break;
			case SpriteDown:
				switch (this.getActivePower()) {
					case "PlantCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.setVelocity(0, config.plantCardVelocity);
						power.anims.play("plant-power-right", true);
						break;
					case "CloudCard":
						power.anims.play("cloud-power", true);
						player.setVelocity(0, config.cloudCardSpeed);
						this.#playDashAnimation();
						break;
					case "SpiritCard":
						this.playSpiritPowerAnimation();
						break;
					case "FireCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.setVelocity(0, config.firePowerVelocity);
						power.anims.play("fire-power-right", true);
						break;
					case "IceCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.setVelocity(0, config.icePowerVelocity);
						power.anims.play("ice-power-right", true);
						break;
					case "WindCard":
						power.setRotation(Phaser.Math.DegToRad(90));
						power.anims.play("wind-power-right", true);
						break;
				}
				break;
			case SpriteLeft:
				power.setRotation(Phaser.Math.DegToRad(0));
				switch (this.getActivePower()) {
					case "PlantCard":
						power.setVelocity(-config.plantCardVelocity, 0);
						power.anims.play("plant-power-right", true);
						power.setFlipX(true);
						break;
					case "CloudCard":
						power.anims.play("cloud-power", true);
						player.setVelocity(-config.cloudCardSpeed, 0);
						this.#playDashAnimation();
						break;
					case "SpiritCard":
						this.playSpiritPowerAnimation();
						break;
					case "FireCard":
						power.setVelocity(-config.firePowerVelocity, 0);
						power.anims.play("fire-power-right", true);
						power.setFlipX(true);
						break;
					case "IceCard":
						power.setVelocity(-config.icePowerVelocity, 0);
						power.anims.play("ice-power-right", true);
						power.setFlipX(true);
						break;
					case "WindCard":
						power.setRotation(Phaser.Math.DegToRad(-180));
						power.anims.play("wind-power-right", true);
						break;
				}
				break;
		}
		power.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			this.#endPowerUse();
		});
	}

	canPlayerMove(): boolean {
		const player = getPlayerOrThrow();
		if (this.isPlayerAttacking()) {
			return false;
		}
		if (player.data.get(DataKeys.IsBeingKnockedBack)) {
			return false;
		}
		if (
			this.isPlayerUsingPower() &&
			!["SpiritCard"].includes(this.getActivePower() as string)
		) {
			return false;
		}
		if (this.isPlayerStunned()) {
			return false;
		}
		if (this.isPlayerFrozen()) {
			return false;
		}
		if (this.#isPressingHeal()) {
			return false;
		}
		if (this.isPlayerFalling()) {
			return false;
		}
		if (this.getPlayerHitPoints() <= 0) {
			return false;
		}
		return true;
	}

	#isPressingHeal(): boolean {
		// Cannot heal when already at full
		if (this.getPlayerHitPoints() === this.getPlayerTotalHitPoints()) {
			return false;
		}
		// Cannot heal without potions
		if (this.getPotionCount() === 0) {
			return false;
		}
		if (this.keyP.isDown || this.keyR.isDown || this.input.gamepad?.pad1?.Y) {
			return true;
		}
		return false;
	}

	isPressingLeft(): boolean {
		if (
			this.keyLeft.isDown ||
			this.keyA.isDown ||
			this.input.gamepad?.pad1?.left ||
			(this.input.gamepad?.pad1?.leftStick.x ?? 0) < 0
		) {
			return true;
		}
		return false;
	}

	isPressingRight(): boolean {
		if (
			this.input.gamepad?.pad1?.right ||
			(this.input.gamepad?.pad1?.leftStick.x ?? 0) > 0
		) {
			return true;
		}
		return this.keyRight.isDown || this.keyD.isDown;
	}

	isPressingUp(): boolean {
		if (
			this.input.gamepad?.pad1?.up ||
			(this.input.gamepad?.pad1?.leftStick.y ?? 0) < 0
		) {
			return true;
		}
		return this.keyUp.isDown || this.keyW.isDown;
	}

	isPressingDown(): boolean {
		if (
			this.input.gamepad?.pad1?.down ||
			(this.input.gamepad?.pad1?.leftStick.y ?? 0) > 0
		) {
			return true;
		}
		return this.keyDown.isDown || this.keyS.isDown;
	}

	finishPlayerAppear() {
		if (this.hasPlayerMovedSinceAppearing) {
			return;
		}
		this.hasPlayerMovedSinceAppearing = true;
		this.time.addEvent({
			delay: config.postAppearInvincibilityTime,
			callback: () => {
				InvinciblePlayerEffect.set("appearing", false);
			},
		});
	}

	updatePlayerMovement(): void {
		const player = getPlayerOrThrow();
		if (
			!this.canPlayerMove() &&
			// I don't fully grok why but if the player can't move while on a
			// platform, when attacking, they stop moving with the platform and fall off.
			!this.isPlayerAttacking()
		) {
			this.walkSound.stop();
			return;
		}

		let isLeft = this.isPressingLeft();
		let isRight = this.isPressingRight();
		let isUp = this.isPressingUp();
		let isDown = this.isPressingDown();
		if (this.isPlayerConfused()) {
			isLeft = this.isPressingUp();
			isRight = this.isPressingDown();
			isUp = this.isPressingRight();
			isDown = this.isPressingLeft();
		}
		const nextDirection = (() => {
			if (isLeft) {
				return SpriteLeft;
			}
			if (isRight) {
				return SpriteRight;
			}
			if (isUp) {
				return SpriteUp;
			}
			if (isDown) {
				return SpriteDown;
			}
			return undefined;
		})();

		// First stop any current movement unless player is on ice. If player is on
		// ice, change velocity if changing direction.
		const isChangingDirection =
			nextDirection && nextDirection !== this.#getPlayerDirection();
		if (!this.isPlayerOnIce() || isChangingDirection) {
			player.body.setVelocity(0);
		}

		switch (nextDirection) {
			case SpriteLeft:
				player.body.setVelocityX(-this.getPlayerSpeed());
				this.setPlayerDirection(SpriteLeft);
				break;
			case SpriteRight:
				player.body.setVelocityX(this.getPlayerSpeed());
				this.setPlayerDirection(SpriteRight);
				break;
			case SpriteUp:
				player.body.setVelocityY(-this.getPlayerSpeed());
				this.setPlayerDirection(SpriteUp);
				break;
			case SpriteDown:
				player.body.setVelocityY(this.getPlayerSpeed());
				this.setPlayerDirection(SpriteDown);
				break;
		}

		player.body.velocity.normalize().scale(this.getPlayerSpeed());

		// Set animation based on direction (if multiple, just pick one)
		switch (nextDirection) {
			case SpriteLeft:
				player.setFlipX(false);
				player.anims.play("left-walk", true);
				this.playWalkSound();
				this.finishPlayerAppear();
				MainEvents.emit(Events.PlayerMoved);
				break;
			case SpriteRight:
				player.setFlipX(true);
				player.anims.play("left-walk", true);
				this.playWalkSound();
				this.finishPlayerAppear();
				MainEvents.emit(Events.PlayerMoved);
				break;
			case SpriteUp:
				player.anims.play("up-walk", true);
				this.playWalkSound();
				this.finishPlayerAppear();
				MainEvents.emit(Events.PlayerMoved);
				break;
			case SpriteDown:
				player.anims.play("down-walk", true);
				this.playWalkSound();
				this.finishPlayerAppear();
				MainEvents.emit(Events.PlayerMoved);
				break;
			default:
				this.walkSound.stop();
				this.setPlayerIdleFrame();
				if (
					this.canPlayerMove() &&
					!this.#isPlayerOnPlatform() &&
					!this.#isPlayerInHole()
				) {
					this.#saveLastPlayerPosition();
				}
		}
		this.resetPlayerHitBox();
	}

	playWalkSound() {
		if (this.walkSound.isPlaying) {
			return;
		}
		this.walkSound.play();
	}

	updatePlayerTint() {
		const player = getPlayerOrThrow();
		if (this.getPlayerHitPoints() === 0) {
			player.setTint(0xff0000);
			return;
		}
		if (this.isPlayerBeingHit()) {
			player.setTint(0xff8587);
			return;
		}
		if (this.isPlayerFrozen()) {
			player.setTint(0x0000ff);
			return;
		}
		if (InvinciblePlayerEffect.get("shielded")) {
			player.setTint(0xc0c0c0);
			return;
		}
		player.clearTint();
	}

	updatePlayerAlpha() {
		const player = getPlayerOrThrow();
		if (this.isGameOver) {
			return;
		}
		if (this.isPlayerInvincible()) {
			player.setAlpha(0.5);
		} else {
			player.clearAlpha();
		}
	}

	updateHealEffectPosition() {
		const player = getPlayerOrThrow();
		if (this.healEffect) {
			this.healEffect.setPosition(
				player.body.center.x + 1,
				player.body.center.y - 1
			);
		}
	}

	updateHeartCard() {
		if (!isAuraActive(this.registry, "HeartCard")) {
			return;
		}
		if (this.heartCardTimer) {
			return;
		}
		this.heartCardTimer = this.time.addEvent({
			repeat: -1,
			delay: config.heartCardHealTime,
			callback: () => {
				this.setPlayerHitPoints(this.getPlayerHitPoints() + 1);
			},
		});
	}

	#updateShieldCard(): void {
		if (!isAuraActive(this.registry, "ShieldCard")) {
			this.#shieldBubble?.destroy();
			this.#shieldBubble = undefined;
			this.shieldTimer?.remove();
			this.shieldTimer = undefined;
			return;
		}
		const player = getPlayerOrThrow();
		if (!this.#shieldBubble && !this.shieldTimer) {
			this.#createShieldBubble();
		}
		this.#shieldBubble?.setPosition(
			player.body.center.x,
			player.body.center.y - 2
		);
		this.#shieldBubble?.setVisible(player.visible && !this.isPlayerFalling());
	}

	#createShieldBubble(): void {
		const player = getPlayerOrThrow();
		const bubble = this.add.circle(
			player.body.center.x,
			player.body.center.y - 2,
			config.shieldBubbleRadius,
			config.shieldBubbleColor,
			0.15
		);
		bubble.setStrokeStyle(1, config.shieldBubbleColor, 0.8);
		bubble.setDepth(config.effectDepth);
		bubble.postFX?.addGlow(config.shieldBubbleColor, 1, 0, false, 0.1, 6);
		this.#shieldBubble = bubble;

		// Grow in, then gently pulse so it reads as a living bubble.
		bubble.setScale(0);
		this.tweens.add({
			targets: bubble,
			scale: 1,
			duration: 300,
			ease: "Back.easeOut",
			onComplete: () => {
				this.tweens.add({
					targets: bubble,
					scale: 1.08,
					alpha: 0.8,
					duration: 700,
					yoyo: true,
					repeat: -1,
					ease: "Sine.easeInOut",
				});
			},
		});
	}

	#popShieldBubble(): void {
		const bubble = this.#shieldBubble;
		if (!bubble) {
			return;
		}
		this.#shieldBubble = undefined;
		this.tweens.killTweensOf(bubble);
		this.iceSound.play();
		vibrate(this, 1, 150);

		const emitter = this.add.particles(bubble.x, bubble.y, "player-hit", {
			frame: [0, 1],
			lifespan: 400,
			speed: { min: 60, max: 120 },
			scale: { start: 0.3, end: 0 },
			tint: config.shieldBubbleColor,
			emitting: false,
		});
		emitter.setDepth(config.effectDepth);
		emitter.explode(12);
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			emitter.destroy();
		});
		this.tweens.add({
			targets: bubble,
			scale: 1.6,
			alpha: 0,
			duration: 200,
			onComplete: () => bubble.destroy(),
		});

		// Give the player a moment to get away from whatever popped the bubble.
		InvinciblePlayerEffect.set("shielded", true);
		this.time.addEvent({
			delay: config.postHitInvincibilityTime,
			callback: () => {
				InvinciblePlayerEffect.set("shielded", false);
			},
		});
		this.#restartShieldRecharge();
	}

	#restartShieldRecharge(): void {
		if (!isAuraActive(this.registry, "ShieldCard") || this.#shieldBubble) {
			return;
		}
		this.shieldTimer?.remove();
		this.shieldTimer = this.time.addEvent({
			delay: config.shieldCardRechargeTime,
			callback: () => {
				this.shieldTimer = undefined;
			},
		});
	}

	updateStatusIcon() {
		const player = getPlayerOrThrow();
		if (this.statusIcon) {
			const newX = player.body.center.x - config.statusIconOffsetX;
			if (newX !== this.statusIcon.x) {
				this.statusIcon.x = newX;
			}
			const newY = player.body.center.y - config.statusIconOffsetY;
			if (newY !== this.statusIcon.y) {
				this.statusIcon.y = newY;
			}
			this.restartStatusBounce();
		}
	}

	#isPlayerInHole(): boolean {
		if (this.isPlayerFalling()) {
			return true;
		}
		const player = getPlayerOrThrow();
		if (player.data.get(DataKeys.IsPlantCardGrappleActive)) {
			return false;
		}
		if (player.data.get(DataKeys.SwordAttackActive)) {
			return false;
		}
		const bottomCenter = getSpriteFeetPosition(player);
		let tile = this.landLayer.getTileAtWorldXY(bottomCenter.x, bottomCenter.y);
		if (!tile?.properties.isHole) {
			return false;
		}
		const bounds = tile.getBounds();
		if (!isRectangle(bounds)) {
			return false;
		}
		if (
			!Phaser.Geom.Rectangle.Contains(bounds, bottomCenter.x, bottomCenter.y)
		) {
			return false;
		}
		if (this.#isPlayerOnPlatform()) {
			return false;
		}
		return true;
	}

	#checkForHoles(): void {
		const isInHole = this.#isPlayerInHole();
		if (!isInHole) {
			this.#cayoteTimer?.remove();
			this.#cayoteTimer = undefined;
			this.#stopFeatherFloat();
		}
		if (this.#cayoteTimer) {
			return;
		}
		if (isInHole) {
			const isFeatherCardActive = isAuraActive(this.registry, "FeatherCard");
			if (isFeatherCardActive) {
				this.#startFeatherFloat();
			}
			this.#cayoteTimer = this.time.addEvent({
				delay: isFeatherCardActive
					? config.featherCardFloatTime
					: config.cayoteTime,
				callback: () => {
					this.#stopFeatherFloat();
					// Fall into the hole the player is over now, which may not be the
					// one they first stepped onto if they floated across several.
					const bounds = this.#getHoleUnderPlayerBounds();
					if (bounds) {
						this.#makePlayerFall(bounds);
					}
				},
			});
		}
	}

	#getHoleUnderPlayerBounds(): Phaser.Geom.Rectangle | undefined {
		const player = getPlayerOrThrow();
		const bottomCenter = getSpriteFeetPosition(player);
		const tile = this.landLayer.getTileAtWorldXY(
			bottomCenter.x,
			bottomCenter.y
		);
		const bounds = tile?.getBounds();
		if (!isRectangle(bounds)) {
			return undefined;
		}
		return bounds;
	}

	#startFeatherFloat(): void {
		if (this.#featherFloatEmitter) {
			return;
		}
		const player = getPlayerOrThrow();
		// Small puffs trail from the player's feet while they float.
		const emitter = this.add.particles(0, 0, "cloud-power", {
			frame: [6, 7, 8],
			follow: player,
			followOffset: { x: 0, y: 8 },
			lifespan: 400,
			frequency: 60,
			speed: { min: 5, max: 15 },
			angle: { min: 60, max: 120 },
			scale: { start: 0.25, end: 0.05 },
			alpha: { start: 0.7, end: 0 },
			tint: 0xffffff,
		});
		emitter.setDepth(player.depth - 1);
		this.#featherFloatEmitter = emitter;
	}

	#stopFeatherFloat(): void {
		const emitter = this.#featherFloatEmitter;
		if (!emitter) {
			return;
		}
		this.#featherFloatEmitter = undefined;
		emitter.stop();
		this.time.addEvent({
			delay: 400,
			callback: () => emitter.destroy(),
		});
	}

	updatePlayer(): void {
		this.updatePlayerTint();
		this.updatePlayerAlpha();
		this.#checkForHoles();
		const player = getPlayerOrThrow();

		savePlayerPositionToRegistry(
			this.registry,
			getSavedDataPlayerPosition(getMap(), player.x, player.y)
		);

		this.#updateSwordHitBox();
		this.#updatePowerHitbox();
		this.#updatePlayerDoorHitBox();
		this.#updatePlayerDamageHitBox();
		this.updatePlayerMovement();
		const direction = player.data.get(DataKeys.PlayerDirection) ?? SpriteDown;
		this.#playerSensor.setDirections([direction]);
		this.#playerSensor.update();
		this.updateHealEffectPosition();
		this.updateHeartCard();
		this.#updateShieldCard();

		if (this.#isPressingHeal() && this.healTimer) {
			player.body.setVelocity(0);
			player.anims.stop();
			this.setPlayerIdleFrame();
			this.#healProgressCircle?.setProgress(this.healTimer.getProgress());
		}
		if (!this.#isPressingHeal() && this.healTimer) {
			this.#stopHealTimer();
			this.#healProgressCircle?.destroy();
		}

		// Keep in mind that the player may be moving unintentionally (eg: via knockback).
		const isMoving =
			player.body.velocity.x !== 0 || player.body.velocity.y !== 0;
		if (isMoving) {
			// This differs from PlayerMoved because this is any movement and PlayerMoved is intentional movement.
			MainEvents.emit(Events.PlayerPositionChanged);
			this.maybePickUpItem();
			this.updateStatusIcon();
		}
		const dashSprite = getSpriteOrThrow("dash");
		dashSprite.setPosition(player.body.center.x, player.body.center.y);
	}

	setPlayerIdleFrame() {
		const player = getPlayerOrThrow();
		// If the player stops moving, stop animations and reset the image to an idle frame in the correct direction.
		player.setFlipX(false);
		switch (this.#getPlayerDirection()) {
			case SpriteLeft:
				player.anims.play("idle-left", true);
				return;
			case SpriteRight:
				player.setFlipX(true);
				player.anims.play("idle-left", true);
				return;
			case SpriteUp:
				player.anims.play("idle-up", true);
				return;
			case SpriteDown:
				player.anims.play("idle-down", true);
				return;
		}
	}

	resetPlayerHitBox() {
		const player = getPlayerOrThrow();
		player.body.setSize(config.playerHitBoxWidth, config.playerHitBoxHeight);
		player.setOrigin(config.playerOriginX, config.playerOriginY);
		player.body.setOffset(
			player.body.offset.x + config.playerHitBoxOffsetX,
			player.body.offset.y + config.playerHitBoxOffsetY
		);
	}
}
