import { config } from "../lib/config";
import {
	Sound,
	getCardinalDirectionsFromVector,
	moveHitboxInFrontOfSprite,
	invertSpriteDirection,
	getRotationFromDirection,
	DataKeys,
	getDirectionOfSpriteMovement,
	SpriteDirection,
	isTilemapTile,
	isDynamicSprite,
	isTileWithPropertiesObject,
	SpriteUp,
	SpriteDown,
	SpriteLeft,
	SpriteRight,
	Events,
	getTilesInRoom,
	createVelocityForDirection,
	vibrate,
	jumpToTileWithArc,
	createShadowSprite,
	getLimitedEndPoint,
	doesTileBlockFire,
	distanceToLine,
	makeFireExplosion,
	knockBack,
	getPositionInFrontOfSprite,
	isEnemy,
	isSpriteInsideSolidTile,
	getSpriteFeetPosition,
} from "./shared";
import { EnemyManager } from "./EnemyManager";
import { TeleportSystem } from "./TeleportSystem";
import { Behavior, BehaviorCompleteCallback } from "./Behavior";
import { MainEvents } from "./MainEvents";
import { Sensor } from "./Sensor";
import { MountainMonster } from "../monsters/MountainMonster";
import {
	PhysicsSpriteComponent,
	TilemapLayer,
	getPlayerOrThrow,
	getPlayerDamageHitboxOrThrow,
	getPhysicsSpriteOrThrow,
	getMap,
	getActiveRoom,
} from "../lib/components";

export class WaitForActive implements Behavior {
	#distanceToActivate: number = 100;
	#waitAnimationKey: string | undefined = undefined;
	#maxWaitTime: number | undefined;
	#hasEnded: boolean = false;
	#invulnerable: boolean = false;
	#isHoldingHittable = false;
	#wasHittable: boolean = true;
	name: string;

	constructor(
		name: string,
		config?: {
			distance?: number;
			maxWaitTime?: number | undefined;
			waitAnimationKey?: string | undefined;
			// The sprite cannot be hit until it becomes active.
			invulnerable?: boolean;
		}
	) {
		this.name = name;
		this.#invulnerable = config?.invulnerable ?? this.#invulnerable;
		if (config?.distance) {
			this.#distanceToActivate = config.distance;
		}
		if (config?.maxWaitTime) {
			this.#maxWaitTime = config.maxWaitTime;
		}
		if (config?.waitAnimationKey) {
			this.#waitAnimationKey = config.waitAnimationKey;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		if (this.#invulnerable) {
			this.#wasHittable = sprite.data.get(DataKeys.Hittable);
			this.#isHoldingHittable = true;
			sprite.data.set(DataKeys.Hittable, false);
		}

		if (this.#waitAnimationKey) {
			sprite.anims.play(this.#waitAnimationKey, true);
		} else {
			sprite.anims.stop();
		}

		if (this.#maxWaitTime) {
			sprite.scene?.time.addEvent({
				delay: this.#maxWaitTime,
				callback: () => {
					sprite?.anims?.stop();
					if (this.#hasEnded) {
						return;
					}
					this.#hasEnded = true;
					this.#restoreHittable(sprite);
					goToNextState();
				},
			});
		}
	}

	cleanUp(sprite: Phaser.GameObjects.Sprite): void {
		this.#restoreHittable(sprite);
	}

	#restoreHittable(sprite: Phaser.GameObjects.Sprite): void {
		if (!this.#isHoldingHittable) {
			return;
		}
		this.#isHoldingHittable = false;
		sprite?.data?.set(DataKeys.Hittable, this.#wasHittable);
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = PhysicsSpriteComponent.get("player");
		if (!player) {
			return;
		}
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const distance = Phaser.Math.Distance.BetweenPoints(
			sprite.body.center,
			player.body.center
		);
		if (distance < this.#distanceToActivate) {
			this.#hasEnded = true;
			this.#restoreHittable(sprite);
			goToNextState();
		}
	}
}

export class Roar implements Behavior {
	name: string;
	#isHoldingHittable = false;
	#wasHittable: boolean = true;

	constructor(name: string) {
		this.name = name;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		// The monster cannot be hit while roaring. This used to be handled by
		// checking the state name in each monster's `isHittable()` but that does
		// not work inside a behavior tree where all nodes share one name.
		this.#wasHittable = sprite.data.get(DataKeys.Hittable);
		this.#isHoldingHittable = true;
		sprite.data.set(DataKeys.Hittable, false);
		sprite.anims.play("roar", true);
		const roar = sprite.scene.sound.add("roar", {
			loop: false,
			volume: 0.9,
		});
		roar.play();
		MainEvents.emit(Events.StunPlayer, true);
		sprite.scene.cameras.main.shake(2000, 0.009, true);
		vibrate(sprite.scene, 2, 1800);

		const emitter = sprite.scene.add.particles(
			sprite.body.center.x,
			sprite.body.center.y - 5,
			"player-hit",
			{
				frame: [0, 1],
				lifespan: 1500,
				speed: { min: 70, max: 150 },
				scale: { start: 0.9, end: 0 },
				alpha: 0.9,
				tint:
					"primaryColor" in sprite
						? (sprite.primaryColor as number)
						: undefined,
				duration: 2000,
			}
		);
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			emitter.destroy();
		});

		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"orange_boom",
			0
		);
		if ("primaryColor" in sprite) {
			effect.setTint(sprite.primaryColor as number);
		}
		effect.setDepth(config.effectDepth);
		effect.anims.play("orange_boom", true);
		sprite.once(Events.MonsterDying, () => {
			effect?.destroy();
		});

		sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			MainEvents.emit(Events.StunPlayer, false);
			roar.stop();
			effect?.destroy();
			this.#restoreHittable(sprite);

			goToNextState();
		});
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
	}

	cleanUp(sprite: Phaser.GameObjects.Sprite): void {
		this.#restoreHittable(sprite);
	}

	#restoreHittable(sprite: Phaser.GameObjects.Sprite): void {
		if (!this.#isHoldingHittable) {
			return;
		}
		this.#isHoldingHittable = false;
		sprite?.data?.set(DataKeys.Hittable, this.#wasHittable);
	}
}

export class SpawnEnemies implements Behavior {
	#maxSpawnedEnemies: number | undefined = undefined;
	#enemiesToSpawn: number = 6;
	#postSpawnTime: number = 1000;
	#createMonster: (
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) => Phaser.GameObjects.Sprite = (scene, enemyManager, x, y) => {
		return new MountainMonster(scene, enemyManager, x, y);
	};
	name: string;

	constructor(
		name: string,
		config?: {
			enemiesToSpawn?: number;
			maxSpawnedEnemies?: number;
			postSpawnTime?: number;
			createMonster: (
				scene: Phaser.Scene,
				enemyManager: EnemyManager,
				x: number,
				y: number
			) => Phaser.GameObjects.Sprite;
		}
	) {
		this.name = name;
		if (config?.enemiesToSpawn) {
			this.#enemiesToSpawn = config.enemiesToSpawn;
		}
		if (config?.maxSpawnedEnemies) {
			this.#maxSpawnedEnemies = config.maxSpawnedEnemies;
		}
		if (config?.postSpawnTime) {
			this.#postSpawnTime = config.postSpawnTime;
		}
		if (config?.createMonster) {
			this.#createMonster = config.createMonster;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		sprite.anims.play(
			{
				key: "spawn",
			},
			true
		);

		for (let x = 0; x < this.#enemiesToSpawn; x++) {
			this.#addEnemy(sprite, enemyManager);
		}

		sprite.scene.time.addEvent({
			delay: this.#postSpawnTime,
			callback: () => {
				goToNextState();
			},
		});
	}

	#addEnemy(sprite: Phaser.GameObjects.Sprite, enemyManager: EnemyManager) {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		const spawnedEnemyCount = sprite.data.get("spawnedEnemyCount") ?? 0;
		if (
			this.#maxSpawnedEnemies &&
			spawnedEnemyCount >= this.#maxSpawnedEnemies
		) {
			return;
		}

		sprite.data.set("spawnedEnemyCount", spawnedEnemyCount + 1);

		const monster = this.#createMonster(
			sprite.scene,
			enemyManager,
			sprite.body.x + 5,
			sprite.body.y + sprite.body.height
		);
		monster.once(Events.MonsterDying, () => {
			const spawnedEnemyCount = sprite.data.get("spawnedEnemyCount") ?? 0;
			sprite?.data?.set("spawnedEnemyCount", spawnedEnemyCount - 1);
		});
		enemyManager.enemies.add(monster);
		sprite.once(Events.MonsterDying, () => {
			monster.emit(Events.MonsterKillRequest);
		});
		MainEvents.once(Events.LeavingRoom, () => {
			monster.emit(Events.MonsterKillRequest);
		});
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
	}
}

export class Nothing implements Behavior {
	#animationKey: string;
	#idleTime: number;
	name: string;

	constructor(name: string, animationKey: string, idleTime: number) {
		this.name = name;
		this.#animationKey = animationKey;
		this.#idleTime = idleTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.anims.play(this.#animationKey, true);
		sprite.scene.time.addEvent({
			delay: this.#idleTime,
			callback: () => {
				goToNextState();
			},
		});
	}
}

export class Idle implements Behavior {
	#animationKey: string;
	#idleTime: number;
	#timer: Phaser.Time.TimerEvent | undefined;
	name: string;

	constructor(name: string, animationKey: string, idleTime: number) {
		this.name = name;
		this.#animationKey = animationKey;
		this.#idleTime = idleTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		sprite.anims.play(this.#animationKey, true);
		this.#timer = sprite.scene.time.addEvent({
			delay: this.#idleTime,
			callback: () => {
				goToNextState();
			},
		});
	}

	cleanUp(): void {
		this.#timer?.destroy();
	}
}

export class Burrow implements Behavior {
	#speed = 90;
	#postAttackTime = 900;
	#travelTime = 600;
	#rumble: boolean = false;
	#hitsOnAppear: boolean = false;
	#targetPosition:
		| { x: number; y: number }
		| (() => { x: number; y: number } | undefined)
		| undefined = undefined;
	#dustEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
	name: string;

	constructor(
		name: string,
		options?: {
			speed?: number;
			// How long to wait at the target before appearing.
			postAttackTime?: number;
			// How long to travel underground to the target.
			travelTime?: number;
			// Kick up dust along the path and shake the ground at the target
			// while waiting so the player can see where it will appear.
			rumble?: boolean;
			hitsOnAppear?: boolean;
			// A function is called when the burrow starts.
			targetPosition?:
				{ x: number; y: number } | (() => { x: number; y: number } | undefined);
		}
	) {
		this.name = name;
		this.#travelTime = options?.travelTime ?? this.#travelTime;
		this.#rumble = options?.rumble ?? this.#rumble;
		this.#speed = options?.speed ?? this.#speed;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
		this.#hitsOnAppear = options?.hitsOnAppear ?? this.#hitsOnAppear;
		this.#targetPosition = options?.targetPosition;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		const player = getPlayerOrThrow();
		const target = (typeof this.#targetPosition === "function"
			? this.#targetPosition()
			: this.#targetPosition) ?? {
			x: player.x,
			y: player.y,
		};
		const shadow = createShadowSprite({
			scene: sprite.scene,
			x: sprite.body.center.x,
			y: sprite.body.center.y,
		});

		let harmless = sprite.data.get(DataKeys.IsHarmless);
		let hittable = sprite.data.get(DataKeys.Hittable);
		let pushable = sprite.data.get(DataKeys.Pushable);
		sprite.data.set(DataKeys.IsHarmless, true);
		sprite.data.set(DataKeys.Hittable, false);
		sprite.data.set(DataKeys.Pushable, false);

		const startX = sprite.x;
		const startY = sprite.y;
		sprite.setVisible(false);
		if (this.#rumble) {
			this.#dustEmitter = sprite.scene.add.particles(
				shadow.x,
				shadow.y,
				"monster_explode1",
				{
					frame: [1, 2, 3],
					lifespan: 500,
					speed: { min: 20, max: 60 },
					angle: { min: 180, max: 360 },
					scale: { start: 0.6, end: 0 },
					alpha: 0.8,
					tint:
						"primaryColor" in sprite
							? (sprite.primaryColor as number)
							: undefined,
					frequency: 40,
				}
			);
			this.#dustEmitter.setDepth(config.effectDepth);
		}
		sprite.scene.tweens.add({
			targets: sprite,
			duration: this.#travelTime,
			x: target.x,
			y: target.y,
			onUpdate: (tween) => {
				const progress = tween.progress;
				// Have shadow follow sprite
				shadow.x = startX + (target.x - startX) * progress;
				shadow.y = startY + (target.y - startY) * progress;
				this.#dustEmitter?.setPosition(shadow.x, shadow.y);
			},
			onComplete: () => {
				if (this.#rumble) {
					sprite.scene.cameras.main.shake(this.#postAttackTime, 0.004);
					vibrate(sprite.scene, 1, this.#postAttackTime);
				}
				sprite.scene.time.addEvent({
					delay: this.#postAttackTime,
					callback: () => {
						sprite?.setVisible(true);
						if (this.#hitsOnAppear) {
							const player = PhysicsSpriteComponent.get("player");
							if (!player) {
								return;
							}
							const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
							sprite?.scene.physics.add.overlap(
								playerDamageHitbox,
								shadow,
								() => {
									MainEvents.emit(Events.EnemyHitPlayer, {
										source: sprite,
										damage: 1,
									});
								}
							);
						}
						shadow?.destroy();
						stopAndDestroyEmitter(this.#dustEmitter);
						this.#dustEmitter = undefined;
						sprite?.data?.set(DataKeys.IsHarmless, harmless);
						sprite?.data?.set(DataKeys.Hittable, hittable);
						sprite?.data?.set(DataKeys.Pushable, pushable);
						goToNextState();
					},
				});
			},
		});
	}

	cleanUp(): void {
		stopAndDestroyEmitter(this.#dustEmitter);
		this.#dustEmitter = undefined;
	}
}

export class Leap implements Behavior {
	#jumpTime = 900;
	#jumpHeight = 30;
	#shakeOnLand: boolean = false;
	#postAttackTime: number = 0;
	#targetPosition: { x: number; y: number } | undefined = undefined;
	#inPlace = false;
	name: string;

	constructor(
		name: string,
		options?: {
			jumpTime?: number;
			jumpHeight?: number;
			shakeOnLand?: boolean;
			postAttackTime?: number;
			targetPosition?: { x: number; y: number };
			/**
			 * Jump straight up and land where the leap started.
			 */
			inPlace?: boolean;
		}
	) {
		this.name = name;
		this.#inPlace = options?.inPlace ?? false;
		this.#jumpTime = options?.jumpTime ?? this.#jumpTime;
		this.#jumpHeight = options?.jumpHeight ?? this.#jumpHeight;
		this.#targetPosition = options?.targetPosition;
		this.#shakeOnLand = options?.shakeOnLand ?? this.#shakeOnLand;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		const player = getPlayerOrThrow();
		const target = this.#inPlace
			? { x: sprite.body.center.x, y: sprite.body.center.y }
			: (this.#targetPosition ?? player);
		const shadow = createShadowSprite({
			scene: sprite.scene,
			x: sprite.body.center.x,
			y: sprite.body.center.y,
		});

		let harmless = sprite.data.get(DataKeys.IsHarmless);
		let hittable = sprite.data.get(DataKeys.Hittable);
		let pushable = sprite.data.get(DataKeys.Pushable);
		sprite.data.set(DataKeys.IsHarmless, true);
		sprite.data.set(DataKeys.Hittable, false);
		sprite.data.set(DataKeys.Pushable, false);

		jumpToTileWithArc({
			sprite,
			targetX: target.x,
			targetY: target.y,
			jumpHeight: this.#jumpHeight,
			duration: this.#jumpTime,
			shadow,
		});

		sprite.scene.time.addEvent({
			delay: this.#jumpTime,
			callback: () => {
				if (this.#shakeOnLand) {
					sprite.scene?.cameras.main.shake(500, 0.02);
					vibrate(sprite.scene, 2, 500);
				}
				shadow?.destroy();
				sprite?.data?.set(DataKeys.IsHarmless, harmless);
				sprite?.data?.set(DataKeys.Hittable, hittable);
				sprite?.data?.set(DataKeys.Pushable, pushable);

				sprite?.scene?.time.addEvent({
					delay: this.#postAttackTime,
					callback: () => {
						goToNextState();
					},
				});
			},
		});
	}
}

export class RandomlyWalk implements Behavior {
	#debugGraphics: Phaser.GameObjects.Graphics | undefined;
	#enemySpeed = 50;
	#minWalkTime = 800;
	#maxWalkTime = 4000;
	name: string;
	#walkSound: Sound;
	#sensor: Sensor;

	constructor(
		name: string,
		config?: {
			speed?: number;
			minWalkTime?: number;
			maxWalkTime?: number;
			walkSound?: Sound;
		}
	) {
		this.name = name;
		if (config?.speed) {
			this.#enemySpeed = config.speed;
		}
		if (config?.minWalkTime) {
			this.#minWalkTime = config.minWalkTime;
		}
		if (config?.maxWalkTime) {
			this.#maxWalkTime = config.maxWalkTime;
		}
		if (config?.walkSound) {
			this.#walkSound = config.walkSound;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		this.#sensor = new Sensor(sprite);
		this.#walkSound =
			this.#walkSound ??
			sprite.scene.sound.add("enemy-walk", {
				loop: true,
				rate: 1.5,
				volume: 0.5,
			});
		this.#walkSound.play();

		const direction = createRandomWalkingDirection(sprite);
		this.#walkInDirection(sprite, direction);

		sprite.on(Events.MonsterDying, () => {
			this.#walkSound.stop();
		});

		sprite.scene.time.addEvent({
			delay: this.#getWalkingTime(),
			callback: () => {
				sprite?.body?.setVelocity(0);
				this.#walkSound.stop();

				goToNextState();
			},
		});
	}

	#getWalkingTime(): number {
		return Phaser.Math.Between(this.#minWalkTime, this.#maxWalkTime);
	}

	#walkInDirection(
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		direction: SpriteDirection
	) {
		sprite.data.set("direction", direction);
		this.#sensor.setDirections([direction]);
		const velocity = createVelocityForDirection(this.#enemySpeed, direction);
		sprite.body.setVelocity(velocity.x, velocity.y);
		sprite.anims.play(getWalkAnimationKeyForDirection(direction), true);
	}

	update(sprite: Phaser.GameObjects.Sprite) {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		this.#sensor.update();

		// If you hit a wall, change direction.
		if (sprite.body?.velocity.x === 0 && sprite.body.velocity.y === 0) {
			const direction = createRandomWalkingDirection(sprite);
			this.#walkInDirection(sprite, direction);
		}

		// If overlapping a hole, reverse direction.
		const landLayer = TilemapLayer.get("Background");
		const tiles = landLayer ? this.#sensor.getOverlappingTiles(landLayer) : [];
		tiles.forEach((tile) => {
			this.#debugGraphics?.lineStyle(2, 0xff0000);
			this.#debugGraphics?.strokeRect(
				tile.pixelX,
				tile.pixelY,
				tile.width,
				tile.height
			);
		});
		if (
			!sprite.data.get(DataKeys.Flying) &&
			tiles.some((tile) => tile.properties.isHole)
		) {
			sprite.body.stop();
			const direction = sprite.data.get("direction");
			this.#walkInDirection(sprite, invertSpriteDirection(direction));
			return;
		}
	}

	cleanUp(sprite: Phaser.GameObjects.Sprite) {
		this.#sensor.destroy();
		this.#debugGraphics?.clear();
		this.#debugGraphics?.destroy();
		if (isDynamicSprite(sprite)) {
			sprite?.body.stop();
			sprite?.anims.stop();
		}
	}
}

export class LeftRightMarch implements Behavior {
	#enemySpeed = 70;
	#minWalkTime = 600;
	#maxWalkTime = 4000;
	#moveUpDown = false;
	#pace = false;
	name: string;

	constructor(
		name: string,
		config?: {
			speed?: number;
			minWalkTime?: number;
			maxWalkTime?: number;
			moveUpDown?: boolean;
			/**
			 * Start toward the middle of the room and turn around at walls so the
			 * walk stays visible in small rooms. Left/right only.
			 */
			pace?: boolean;
		}
	) {
		this.name = name;
		this.#pace = config?.pace ?? this.#pace;
		if (config?.speed) {
			this.#enemySpeed = config.speed;
		}
		if (config?.minWalkTime) {
			this.#minWalkTime = config.minWalkTime;
		}
		if (config?.maxWalkTime) {
			this.#maxWalkTime = config.maxWalkTime;
		}
		if (config?.moveUpDown) {
			this.#moveUpDown = config.moveUpDown;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}

		const direction = this.#moveUpDown
			? getWalkingDirectionUpDown(sprite)
			: this.#pace
				? getWalkingDirectionTowardRoomCenter(sprite)
				: getWalkingDirectionLeftRight(sprite);
		sprite.data.set("direction", direction);
		const walkSound = sprite.scene.sound.add("enemy-walk", {
			loop: true,
			rate: 1.5,
			volume: 0.5,
		});
		walkSound.play();
		switch (direction) {
			case SpriteUp:
				sprite.anims.play("up", true);
				sprite.body.setVelocityY(-this.#enemySpeed);
				break;
			case SpriteDown:
				sprite.anims.play("down", true);
				sprite.body.setVelocityY(this.#enemySpeed);
				break;
			case SpriteRight:
				sprite.anims.play("right", true);
				sprite.body.setVelocityX(this.#enemySpeed);
				break;
			case SpriteLeft:
				sprite.anims.play("left", true);
				sprite.body.setVelocityX(-this.#enemySpeed);
				break;
		}

		sprite.scene.time.addEvent({
			delay: this.#getWalkingTime(),
			callback: () => {
				walkSound.stop();
				// sprite may have been destroyed before this happens
				sprite?.body?.setVelocity(0);

				goToNextState();
			},
		});
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!this.#pace || this.#moveUpDown || !isDynamicSprite(sprite)) {
			return;
		}
		if (sprite.body.blocked.left && sprite.body.velocity.x <= 0) {
			sprite.data.set("direction", SpriteRight);
			sprite.anims.play("right", true);
			sprite.body.setVelocityX(this.#enemySpeed);
		} else if (sprite.body.blocked.right && sprite.body.velocity.x >= 0) {
			sprite.data.set("direction", SpriteLeft);
			sprite.anims.play("left", true);
			sprite.body.setVelocityX(-this.#enemySpeed);
		}
	}

	#getWalkingTime(): number {
		return Phaser.Math.Between(this.#minWalkTime, this.#maxWalkTime);
	}
}

export class RandomTeleport implements Behavior {
	#postTeleportDelay = 1000;
	#minDistanceFromPlayer = 0;
	#maxDistanceFromPlayer = Infinity;
	name: string;

	constructor(
		name: string,
		config?: {
			postTeleportDelay?: number;
			// Land at least this far from the player (if there's room).
			minDistanceFromPlayer?: number;
			// Land no farther than this from the player (if there's room).
			maxDistanceFromPlayer?: number;
		}
	) {
		this.name = name;
		this.#postTeleportDelay =
			config?.postTeleportDelay ?? this.#postTeleportDelay;
		this.#minDistanceFromPlayer =
			config?.minDistanceFromPlayer ?? this.#minDistanceFromPlayer;
		this.#maxDistanceFromPlayer =
			config?.maxDistanceFromPlayer ?? this.#maxDistanceFromPlayer;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		const activeRoom = getActiveRoom();
		if (!activeRoom) {
			throw new Error("Cannot create monster outside of room");
		}
		sprite.body.setVelocity(0);

		sprite.scene.anims.create({
			key: "teleport",
			frames: sprite.anims.generateFrameNumbers("white_fire_circle"),
			frameRate: 24,
			repeat: 0,
			showOnStart: true,
			hideOnComplete: true,
		});
		const effect1 = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"teleport",
			0
		);
		effect1.setDepth(config.effectDepth);
		effect1.anims.play("teleport", true);
		sprite.scene.sound.play("holy");
		sprite.once(Events.MonsterDying, () => {
			effect1?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect1?.destroy();
		});

		const roomObject = activeRoom;
		if (
			!roomObject.x ||
			!roomObject.y ||
			!roomObject.width ||
			!roomObject.height
		) {
			console.warn("No room to teleport to");
			goToNextState();
			return;
		}

		const system = new TeleportSystem(sprite.scene);
		const landLayer = getMap().getLayer("Background");
		if (!landLayer) {
			throw new Error("Could not find bg layer for RandomTeleport");
		}
		const stuffLayer = getMap().getLayer("Stuff");
		if (!stuffLayer) {
			throw new Error("Could not find stuff layer for RandomTeleport");
		}
		system.teleportWithPhysicsCheck(sprite, roomObject, {
			collisionLayers: [landLayer.tilemapLayer, stuffLayer.tilemapLayer],
			awayFrom: getPlayerOrThrow().body.center,
			minDistance: this.#minDistanceFromPlayer,
			maxDistance: this.#maxDistanceFromPlayer,
		});

		const effect2 = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"teleport",
			0
		);
		effect2.setDepth(8);
		effect2.anims.play("teleport", true);
		sprite.once(Events.MonsterDying, () => {
			effect2?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect2?.destroy();
		});

		// Move to next state
		sprite.scene.time.addEvent({
			delay: this.#postTeleportDelay,
			callback: () => {
				effect1?.destroy();
				effect2?.destroy();

				goToNextState();
			},
		});
	}
}

export class TeleportToPlatform implements Behavior {
	#postTeleportDelay = 1500;
	name: string;

	constructor(name: string, postTeleportDelay: number) {
		this.name = name;
		this.#postTeleportDelay = postTeleportDelay;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		const activeRoom = getActiveRoom();
		if (!activeRoom) {
			throw new Error("Cannot create monster outside of room");
		}
		sprite.body.setVelocity(0);

		sprite.scene.anims.create({
			key: "teleport",
			frames: sprite.anims.generateFrameNumbers("white_fire_circle"),
			frameRate: 24,
			repeat: 0,
			showOnStart: true,
			hideOnComplete: true,
		});
		const effect1 = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"teleport",
			0
		);
		effect1.setDepth(config.effectDepth);
		effect1.anims.play("teleport", true);
		sprite.scene.sound.play("holy");
		sprite.once(Events.MonsterDying, () => {
			effect1?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect1?.destroy();
		});

		// Get all platform tiles in room
		const tiles = getTilesInRoom(getMap(), activeRoom).filter((tile) => {
			if (isTileWithPropertiesObject(tile) && tile.properties.isPlatform) {
				return true;
			}
			return false;
		});
		if (tiles.length < 1) {
			console.warn("Too few platform tiles in room to teleport to");

			goToNextState();
		}
		// Choose furthest tile
		let targetTile = tiles[0];
		let lastDistance = 0;
		tiles.forEach((tile) => {
			const distance = Phaser.Math.Distance.BetweenPoints(sprite.body.center, {
				x: tile.pixelX,
				y: tile.pixelY,
			});
			if (distance > lastDistance) {
				lastDistance = distance;
				targetTile = tile;
			}
		});
		sprite.setVisible(false);
		const x = targetTile.pixelX + targetTile.width / 2;

		// Create movement effect between tiles
		const moveEffect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"teleport",
			0
		);
		moveEffect.setDepth(8);
		moveEffect.anims.play(
			{
				key: "teleport",
				repeat: -1,
			},
			true
		);
		sprite.scene.tweens.add({
			targets: moveEffect,
			duration: 400,
			x,
			y: targetTile.pixelY,
			onComplete: () => {
				moveEffect?.destroy();
			},
		});
		sprite.once(Events.MonsterDying, () => {
			moveEffect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			moveEffect?.destroy();
		});

		// Move to tile
		sprite.setPosition(x, targetTile.pixelY);
		sprite.setVisible(true);
		sprite.scene.sound.play("holy");

		const effect2 = sprite.scene.add.sprite(
			x,
			targetTile.pixelY,
			"teleport",
			0
		);
		effect2.setDepth(8);
		effect2.anims.play("teleport", true);
		sprite.once(Events.MonsterDying, () => {
			effect2?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect2?.destroy();
		});

		// Move to next state
		sprite.scene.time.addEvent({
			delay: this.#postTeleportDelay,
			callback: () => {
				effect1?.destroy();
				effect2?.destroy();

				goToNextState();
			},
		});
	}
}

export class TeleportToWater implements Behavior {
	#postTeleportDelay = 1000;
	name: string;

	constructor(name: string) {
		this.name = name;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		const activeRoom = getActiveRoom();
		if (!activeRoom) {
			throw new Error("Cannot create monster outside of room");
		}
		sprite.body.setVelocity(0);
		// Get all water tiles in room
		let tiles = getTilesInRoom(getMap(), activeRoom).filter((tile) => {
			if (isTileWithPropertiesObject(tile) && tile.properties.isWater) {
				return true;
			}
			return false;
		});
		if (tiles.length < 1) {
			console.warn("No water tiles in room to teleport to");

			goToNextState();
		}
		// Choose tile at random
		const targetTile = tiles[Phaser.Math.Between(0, tiles.length - 1)];
		const x = targetTile.pixelX + targetTile.width / 2;
		// Move to tile
		sprite.setPosition(x, targetTile.pixelY);
		sprite.scene.sound.play("holy");

		// Move to next state
		sprite.scene.time.addEvent({
			delay: this.#postTeleportDelay,
			callback: () => {
				goToNextState();
			},
		});
	}
}

export class PowerUp implements Behavior {
	#chargeTime = 1300;
	#scale = 1;
	#effect: Phaser.GameObjects.Sprite;
	name: string;

	constructor(
		name: string,
		config?: {
			scale?: number;
			chargeTime?: number;
		}
	) {
		this.name = name;
		if (config?.scale) {
			this.#scale = config.scale;
		}
		if (config?.chargeTime) {
			this.#chargeTime = config.chargeTime;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.scene.anims.create({
			key: "powerup",
			frames: sprite.anims.generateFrameNumbers("ice_powerup"),
			frameRate: 24,
			repeat: -1,
			showOnStart: true,
			hideOnComplete: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"powerup",
			0
		);
		if ("primaryColor" in sprite) {
			effect.setTint(sprite.primaryColor as number);
		}
		effect.setScale(this.#scale);
		effect.setDepth(config.effectDepth);
		effect.setAlpha(0.7);
		effect.anims.play("powerup", true);
		this.#effect = effect;
		sprite.scene.sound.play("ice-charge");
		sprite.once(Events.MonsterDying, () => {
			sprite.scene?.sound.stopByKey("ice-charge");
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect?.destroy();
		});
		sprite.scene.time.addEvent({
			delay: this.#chargeTime,
			callback: () => {
				sprite?.scene?.sound.stopByKey("ice-charge");
				effect?.destroy();

				goToNextState();
			},
		});
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!sprite?.body) {
			return;
		}
		if (!isDynamicSprite(sprite)) {
			return;
		}
		this.#effect?.setPosition(sprite.body.center.x, sprite.body.center.y);
	}
}

interface SavedTint {
	isTinted: boolean;
	tintFill: boolean;
	color: number;
}

function saveTint(sprite: Phaser.GameObjects.Sprite): SavedTint {
	// A fill tint is always a brief flash (eg: when the monster is hit) so we
	// must not save it or we'd restore the flash and the sprite would be stuck
	// that color.
	if (sprite.tintFill) {
		return { isTinted: false, tintFill: false, color: 0xffffff };
	}
	return {
		isTinted: sprite.isTinted,
		tintFill: sprite.tintFill,
		color: sprite.tintTopLeft,
	};
}

function restoreTint(sprite: Phaser.GameObjects.Sprite, saved: SavedTint) {
	if (!saved.isTinted) {
		sprite.clearTint();
		return;
	}
	if (saved.tintFill) {
		sprite.setTintFill(saved.color);
		return;
	}
	sprite.setTint(saved.color);
}

/**
 * Warn the player that an attack is coming using effects and movement rather
 * than animation frames.
 *
 * The sprite stops and then, depending on the options:
 *
 * - `squash`: crouches by tweening its scale (eg: 0.15 is 15% wider and
 *   shorter) and snaps back to normal when the telegraph ends, which reads as
 *   releasing into the attack.
 * - `shake`: rumbles in place by this many pixels.
 * - `flashColor`: blinks this color during the second half of the telegraph.
 * - `dust`: kicks up dust at its feet.
 * - `sound`: plays this sound key until the telegraph ends.
 *
 * Use a different combination (especially of `flashColor`) for each attack so
 * the player can learn to read them.
 */
export class Telegraph implements Behavior {
	name: string;
	#duration: number = 600;
	#squash: number = 0;
	#shake: number = 0;
	#flashColor: number | undefined;
	#dust: boolean = false;
	#soundKey: string | undefined;
	#chargeColor: number | undefined;

	#sprite: Phaser.GameObjects.Sprite | undefined;
	#original: { scaleX: number; scaleY: number } | undefined;
	#shakeOffset: number = 0;
	#savedTint: SavedTint | undefined;
	#tweens: Phaser.Tweens.Tween[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];
	#sound: Phaser.Sound.BaseSound | undefined;
	#dustEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
	#chargeEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;

	constructor(
		name: string,
		config?: {
			duration?: number;
			squash?: number;
			shake?: number;
			flashColor?: number;
			dust?: boolean;
			sound?: string;
			// Glowing sparks of this color rush in to the sprite and it releases a
			// shockwave of light at the end. Effects aren't hidden in dark rooms,
			// so this can be seen from anywhere.
			charge?: number;
		}
	) {
		this.name = name;
		this.#duration = config?.duration ?? this.#duration;
		this.#squash = config?.squash ?? this.#squash;
		this.#shake = config?.shake ?? this.#shake;
		this.#flashColor = config?.flashColor;
		this.#dust = config?.dust ?? this.#dust;
		this.#soundKey = config?.sound;
		this.#chargeColor = config?.charge;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		this.#sprite = sprite;
		this.#original = { scaleX: sprite.scaleX, scaleY: sprite.scaleY };
		this.#savedTint = saveTint(sprite);

		if (this.#squash) {
			this.#tweens.push(
				sprite.scene.tweens.add({
					targets: sprite,
					scaleX: this.#original.scaleX * (1 + this.#squash),
					scaleY: this.#original.scaleY * (1 - this.#squash),
					duration: this.#duration * 0.7,
					ease: "Sine.easeOut",
				})
			);
		}

		if (this.#shake) {
			// Shake relative to wherever the sprite is so that we don't undo any
			// knockback that happens during the telegraph.
			this.#tweens.push(
				sprite.scene.tweens.addCounter({
					from: -this.#shake,
					to: this.#shake,
					duration: 40,
					yoyo: true,
					repeat: -1,
					onUpdate: (tween) => {
						const offset = tween.getValue() ?? 0;
						sprite.x += offset - this.#shakeOffset;
						this.#shakeOffset = offset;
					},
				})
			);
		}

		if (this.#flashColor !== undefined) {
			const flashColor = this.#flashColor;
			const savedTint = this.#savedTint;
			let isFlashing = false;
			this.#timers.push(
				sprite.scene.time.addEvent({
					delay: this.#duration / 2,
					callback: () => {
						this.#timers.push(
							sprite.scene.time.addEvent({
								delay: 90,
								loop: true,
								callback: () => {
									isFlashing = !isFlashing;
									if (isFlashing) {
										sprite.setTintFill(flashColor);
									} else {
										restoreTint(sprite, savedTint);
									}
								},
							})
						);
					},
				})
			);
		}

		if (this.#dust) {
			this.#dustEmitter = sprite.scene.add.particles(
				sprite.body.center.x,
				sprite.body.bottom,
				"monster_explode1",
				{
					frame: [1, 2, 3],
					lifespan: 400,
					speed: { min: 20, max: 50 },
					angle: { min: 180, max: 360 },
					scale: { start: 0.4, end: 0 },
					alpha: 0.7,
					tint:
						"primaryColor" in sprite
							? (sprite.primaryColor as number)
							: undefined,
					frequency: 80,
				}
			);
			this.#dustEmitter.setDepth(config.effectDepth);
		}

		if (this.#soundKey) {
			this.#sound = sprite.scene.sound.add(this.#soundKey);
			this.#sound.play();
		}

		if (this.#chargeColor !== undefined) {
			this.#charge(sprite, this.#chargeColor);
		}

		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: this.#duration,
				callback: () => {
					this.#restore();
					goToNextState();
				},
			})
		);
	}

	#charge(
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		color: number
	): void {
		const center = { x: sprite.body.center.x, y: sprite.body.center.y };
		const radius = 40;
		this.#chargeEmitter = sprite.scene.add.particles(
			center.x,
			center.y,
			"monster_explode1",
			{
				frame: [1, 2],
				emitZone: {
					type: "edge",
					source: new Phaser.Geom.Circle(0, 0, radius),
					quantity: 24,
				},
				moveToX: 0,
				moveToY: 0,
				lifespan: 350,
				scale: { start: 0.6, end: 0.2 },
				alpha: { start: 0.3, end: 1 },
				tint: color,
				blendMode: Phaser.BlendModes.ADD,
				frequency: 30,
				quantity: 2,
			}
		);
		this.#chargeEmitter.setDepth(config.effectDepth);

		// The shockwave is its own object so it can outlive the telegraph.
		const flashTime = 120;
		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: Math.max(0, this.#duration - flashTime),
				callback: () => {
					const ring = sprite.scene.add.circle(
						center.x,
						center.y,
						radius,
						color,
						0.25
					);
					ring.setStrokeStyle(3, 0xffffff, 1);
					ring.setDepth(config.effectDepth);
					ring.setBlendMode(Phaser.BlendModes.ADD);
					ring.setScale(0.2);
					sprite.scene.tweens.add({
						targets: ring,
						scale: 1.3,
						alpha: 0,
						duration: 350,
						ease: "Cubic.easeOut",
						onComplete: () => ring.destroy(),
					});
				},
			})
		);
	}

	cleanUp(): void {
		this.#restore();
	}

	#restore(): void {
		this.#tweens.forEach((tween) => tween.remove());
		this.#tweens = [];
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#sound?.stop();
		this.#sound?.destroy();
		this.#sound = undefined;
		stopAndDestroyEmitter(this.#dustEmitter);
		this.#dustEmitter = undefined;
		stopAndDestroyEmitter(this.#chargeEmitter);
		this.#chargeEmitter = undefined;

		const sprite = this.#sprite;
		if (!sprite?.scene) {
			return;
		}
		sprite.x -= this.#shakeOffset;
		this.#shakeOffset = 0;
		if (this.#original) {
			sprite.setScale(this.#original.scaleX, this.#original.scaleY);
			this.#original = undefined;
		}
		if (this.#savedTint) {
			restoreTint(sprite, this.#savedTint);
			this.#savedTint = undefined;
		}
	}
}

/**
 * The sprite is exhausted for a time, giving the player an opening to attack.
 *
 * This is shown without animation frames: the animation freezes, the sprite
 * turns grey, breathes heavily (by tweening its scale), and drips sweat. It
 * can also be knocked back by attacks while tired (`pushable`, default true).
 */
export class Tired implements Behavior {
	name: string;
	#duration: number = 1500;
	#tint: number = 0x8a8a8a;
	#pushable: boolean = true;
	#statusIconFrame: number | undefined;
	#statusIcon: Phaser.GameObjects.Sprite | undefined;

	#sprite: Phaser.GameObjects.Sprite | undefined;
	#original: { scaleX: number; scaleY: number } | undefined;
	#savedTint: SavedTint | undefined;
	#wasPushable: boolean | undefined;
	#tweens: Phaser.Tweens.Tween[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];

	constructor(
		name: string,
		config?: {
			duration?: number;
			tint?: number;
			pushable?: boolean;
			// Show a speech bubble with this frame of the "status-icons" sheet
			// (like the one shown when the player is confused), eg: to say that
			// the monster is stunned.
			statusIcon?: number;
		}
	) {
		this.name = name;
		this.#duration = config?.duration ?? this.#duration;
		this.#tint = config?.tint ?? this.#tint;
		this.#pushable = config?.pushable ?? this.#pushable;
		this.#statusIconFrame = config?.statusIcon;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		sprite.anims.pause();
		this.#sprite = sprite;
		this.#original = { scaleX: sprite.scaleX, scaleY: sprite.scaleY };
		this.#savedTint = saveTint(sprite);
		sprite.setTint(this.#tint);
		this.#wasPushable = sprite.data.get(DataKeys.Pushable);
		sprite.data.set(DataKeys.Pushable, this.#pushable);

		this.#tweens.push(
			sprite.scene.tweens.add({
				targets: sprite,
				scaleY: this.#original.scaleY * 0.93,
				duration: 450,
				yoyo: true,
				repeat: -1,
				ease: "Sine.easeInOut",
			})
		);

		if (this.#statusIconFrame !== undefined) {
			const position = this.#getStatusIconPosition(sprite);
			const icon = sprite.scene.add.sprite(
				position.x,
				position.y,
				"status-icons",
				this.#statusIconFrame
			);
			icon.setDepth(config.effectDepth);
			this.#statusIcon = icon;
		}

		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: 500,
				loop: true,
				callback: () => this.#sweat(),
			})
		);

		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: this.#duration,
				callback: () => {
					this.#restore();
					goToNextState();
				},
			})
		);
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		// Getting hit clears the tint so we put it back.
		if (this.#savedTint && !sprite.isTinted) {
			sprite.setTint(this.#tint);
		}
		if (this.#statusIcon) {
			// Bob up and down like the player's status icon.
			const position = this.#getStatusIconPosition(sprite);
			const bob = Math.abs(Math.sin(sprite.scene.time.now / 250)) * 4;
			this.#statusIcon.setPosition(position.x, position.y - bob);
		}
	}

	#getStatusIconPosition(sprite: Phaser.GameObjects.Sprite): {
		x: number;
		y: number;
	} {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			return { x: sprite.x, y: sprite.y };
		}
		// Above and to the left of the monster's head so the bubble's tail
		// (at its bottom right) points at it.
		return { x: sprite.body.left - 8, y: sprite.body.top - 14 };
	}

	cleanUp(): void {
		this.#restore();
	}

	#sweat(): void {
		const sprite = this.#sprite;
		if (!sprite?.body || !isDynamicSprite(sprite)) {
			return;
		}
		const emitter = sprite.scene.add.particles(
			sprite.body.center.x,
			sprite.body.top - 4,
			"monster_explode1",
			{
				frame: [1, 2],
				lifespan: 500,
				speedX: { min: -30, max: 30 },
				speedY: { min: -40, max: -20 },
				gravityY: 160,
				scale: { start: 0.3, end: 0 },
				alpha: 0.8,
				tint: 0x9fd8ff,
				emitting: false,
			}
		);
		emitter.setDepth(config.effectDepth);
		emitter.explode(2);
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			emitter?.destroy();
		});
	}

	#restore(): void {
		this.#tweens.forEach((tween) => tween.remove());
		this.#tweens = [];
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#statusIcon?.destroy();
		this.#statusIcon = undefined;

		const sprite = this.#sprite;
		if (!sprite?.scene) {
			return;
		}
		if (this.#original) {
			sprite.setScale(this.#original.scaleX, this.#original.scaleY);
			sprite.anims.resume();
			this.#original = undefined;
		}
		if (this.#savedTint) {
			restoreTint(sprite, this.#savedTint);
			this.#savedTint = undefined;
		}
		if (this.#wasPushable !== undefined) {
			sprite.data?.set(DataKeys.Pushable, this.#wasPushable);
			this.#wasPushable = undefined;
		}
	}
}

/**
 * Step away from the player for a moment, eg: to wind up before a charge.
 */
export class BackAway implements Behavior {
	name: string;
	#speed: number = 30;
	#duration: number = 400;
	#timer: Phaser.Time.TimerEvent | undefined;
	#sprite: Phaser.GameObjects.Sprite | undefined;

	constructor(
		name: string,
		config?: {
			speed?: number;
			duration?: number;
		}
	) {
		this.name = name;
		this.#speed = config?.speed ?? this.#speed;
		this.#duration = config?.duration ?? this.#duration;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		this.#sprite = sprite;
		const player = getPlayerOrThrow();
		const awayFromPlayer = new Phaser.Math.Vector2(
			sprite.body.center.x - player.body.center.x,
			sprite.body.center.y - player.body.center.y
		)
			.normalize()
			.scale(this.#speed);
		sprite.body.setVelocity(awayFromPlayer.x, awayFromPlayer.y);

		this.#timer = sprite.scene.time.addEvent({
			delay: this.#duration,
			callback: () => {
				this.#timer = undefined;
				sprite?.body?.stop();
				goToNextState();
			},
		});
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
		if (this.#sprite?.body && isDynamicSprite(this.#sprite)) {
			this.#sprite.body.stop();
		}
	}
}

/**
 * Walk the center of the sprite through a list of points, eg: a path around
 * obstacles. Gives up and succeeds if it takes too long, eg: if it gets stuck.
 */
export class WalkPath implements Behavior {
	name: string;
	#speed: number = 60;
	#getPath: () => Array<{ x: number; y: number }>;
	#path: Array<{ x: number; y: number }> = [];
	#timer: Phaser.Time.TimerEvent | undefined;
	#walkSound: Phaser.Sound.BaseSound | undefined;
	#sprite: Phaser.GameObjects.Sprite | undefined;
	#goToNextState: BehaviorCompleteCallback | undefined;

	constructor(
		name: string,
		config: {
			path: () => Array<{ x: number; y: number }>;
			speed?: number;
		}
	) {
		this.name = name;
		this.#getPath = config.path;
		this.#speed = config.speed ?? this.#speed;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		this.#sprite = sprite;
		this.#goToNextState = goToNextState;
		this.#path = [...this.#getPath()];

		let distance = 0;
		let previous: { x: number; y: number } = sprite.body.center;
		this.#path.forEach((point) => {
			distance += Phaser.Math.Distance.BetweenPoints(previous, point);
			previous = point;
		});
		this.#timer = sprite.scene.time.addEvent({
			delay: (distance / this.#speed) * 1000 + 1000,
			callback: () => {
				this.#timer = undefined;
				this.#finish();
			},
		});

		this.#walkSound = sprite.scene.sound.add("enemy-walk", {
			loop: true,
			rate: 1.5,
			volume: 0.5,
		});
		this.#walkSound.play();
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!this.#goToNextState || !isDynamicSprite(sprite)) {
			return;
		}
		// Close enough to a point to move on to the next one.
		const arriveDistance = 2;
		while (
			this.#path[0] &&
			Phaser.Math.Distance.BetweenPoints(sprite.body.center, this.#path[0]) <=
				arriveDistance
		) {
			this.#path.shift();
		}
		const next = this.#path[0];
		if (!next) {
			this.#finish();
			return;
		}
		const velocity = new Phaser.Math.Vector2(
			next.x - sprite.body.center.x,
			next.y - sprite.body.center.y
		)
			.normalize()
			.scale(this.#speed);
		sprite.body.setVelocity(velocity.x, velocity.y);
		const direction =
			Math.abs(velocity.x) >= Math.abs(velocity.y)
				? velocity.x > 0
					? SpriteRight
					: SpriteLeft
				: velocity.y > 0
					? SpriteDown
					: SpriteUp;
		sprite.anims.play(getWalkAnimationKeyForDirection(direction), true);
	}

	#finish(): void {
		const goToNextState = this.#goToNextState;
		this.#goToNextState = undefined;
		this.cleanUp();
		goToNextState?.();
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
		this.#walkSound?.stop();
		this.#walkSound?.destroy();
		this.#walkSound = undefined;
		if (this.#sprite?.body && isDynamicSprite(this.#sprite)) {
			this.#sprite.body.stop();
			this.#sprite.anims.stop();
		}
	}
}

/**
 * Shake the camera (and vibrate the gamepad) and succeed immediately.
 */
export class ShakeCamera implements Behavior {
	name: string;
	#duration: number = 500;
	#intensity: number = 0.02;

	constructor(
		name: string,
		config?: {
			duration?: number;
			intensity?: number;
		}
	) {
		this.name = name;
		this.#duration = config?.duration ?? this.#duration;
		this.#intensity = config?.intensity ?? this.#intensity;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		sprite.scene.cameras.main.shake(this.#duration, this.#intensity);
		vibrate(sprite.scene, 2, this.#duration);
		goToNextState();
	}
}

function stopAndDestroyEmitter(
	emitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined
): void {
	if (!emitter) {
		return;
	}
	// Let the existing particles fade out rather than vanishing.
	emitter.stop();
	emitter.scene?.time.addEvent({
		delay: 500,
		callback: () => emitter?.destroy(),
	});
}

export class SlashTowardPlayer implements Behavior {
	name: string;
	#speed = 100;
	#hitboxSize = 30;
	#effect: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;

	constructor(name: string, speed: number) {
		this.name = name;
		this.#speed = speed;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!sprite.body || !isDynamicSprite(sprite) || !isDynamicSprite(player)) {
			throw new Error("Could not update monster");
		}

		sprite.scene.physics.moveTo(
			sprite,
			player.body.center.x,
			player.body.center.y,
			this.#speed
		);
		// FIXME: change this to be the facing direction instead of the moving direction (eg: if you hit a wall you will stop moving but will continue facing)
		const direction = getDirectionOfSpriteMovement(sprite.body);
		if (!direction) {
			return;
		}
		sprite.data.set("direction", direction);
		sprite.anims.play(getWalkAnimationKeyForDirection(direction), true);

		sprite.scene.anims.create({
			key: "slash-effect",
			frames: sprite.anims.generateFrameNumbers("slash-effect"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"slash-effect",
			0
		);
		sprite.scene.physics.add.existing(effect);
		if (!isDynamicSprite(effect)) {
			throw new Error("Slash effect is broken");
		}
		this.#effect = effect;
		this.#effect.setSize(this.#hitboxSize, this.#hitboxSize);
		this.#effect.setDisplaySize(this.#hitboxSize, this.#hitboxSize);
		this.#effect.setDepth(config.effectDepth);
		moveHitboxInFrontOfSprite(sprite, direction, this.#effect);
		this.#effect.anims.play("slash-effect", true);
		sprite.scene.sound.play("attack");

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, this.#effect, () => {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
		});

		sprite.once(Events.MonsterDying, () => {
			this.#effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			this.#effect?.destroy();
		});
		this.#effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			this.#effect?.destroy();

			goToNextState();
		});
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		// FIXME: change this to be the facing direction instead of the moving direction (eg: if you hit a wall you will stop moving but will continue facing)
		const direction = getDirectionOfSpriteMovement(sprite.body);
		if (!direction) {
			return;
		}
		if (isDynamicSprite(this.#effect)) {
			moveHitboxInFrontOfSprite(sprite, direction, this.#effect);
		}
	}
}

export class BigSwing implements Behavior {
	name: string;

	constructor(name: string) {
		this.name = name;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.scene.anims.create({
			key: "slash-effect",
			frames: sprite.anims.generateFrameNumbers("slash-effect"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"slash-effect",
			0
		);
		sprite.scene.physics.add.existing(effect);
		effect.setSize(sprite.body.width * 4, sprite.body.height * 4);
		effect.setDisplaySize(sprite.body.width * 4, sprite.body.height * 4);
		effect.setDepth(config.effectDepth);
		effect.anims.play("slash-effect", true);
		sprite.scene.sound.play("attack");

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
		});

		sprite.once(Events.MonsterDying, () => {
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect?.destroy();
		});
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect?.destroy();

			goToNextState();
		});
	}
}

export class IceAttack implements Behavior {
	name: string;
	#freezePlayerTime = 3000;

	constructor(name: string) {
		this.name = name;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.scene.anims.create({
			key: "ice_attack",
			frames: sprite.anims.generateFrameNumbers("ice_attack"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"ice_attack",
			0
		);
		sprite.scene.physics.add.existing(effect);
		// Both use width so this remains square
		effect.setSize(sprite.body.width * 5, sprite.body.width * 5);
		effect.setDisplaySize(sprite.body.width * 5, sprite.body.width * 5);
		effect.setDepth(config.effectDepth);
		effect.anims.play("ice_attack", true);
		sprite.scene.sound.play("ice");

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			MainEvents.emit(Events.FreezePlayer, true);
			sprite?.scene?.time.addEvent({
				delay: this.#freezePlayerTime,
				callback: () => {
					MainEvents.emit(Events.FreezePlayer, false);
				},
			});
		});

		sprite.once(Events.MonsterDying, () => {
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect?.destroy();
		});
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect?.destroy();

			goToNextState();
		});
	}
}

export class StickyPoison implements Behavior {
	#poisonHitDelay = 2000;
	#speed = 300;
	#isStuck = false;
	name: string;

	constructor(
		name: string,
		options?: {
			poisonHitDelay: number;
		}
	) {
		this.name = name;
		this.#poisonHitDelay = options?.poisonHitDelay
			? options.poisonHitDelay
			: this.#poisonHitDelay;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!sprite.body || !isDynamicSprite(sprite) || !player.body) {
			throw new Error("Could not update monster");
		}

		this.#isStuck = true;

		sprite.scene.time.addEvent({
			repeat: 5,
			delay: this.#poisonHitDelay,
			callback: () => {
				if (this.#isStuck) {
					MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
					return;
				}

				goToNextState();
			},
		});
		sprite.once(Events.MonsterDying, () => {
			this.#isStuck = false;
		});
		MainEvents.once(Events.LeavingRoom, () => {
			this.#isStuck = false;
		});
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		_goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!sprite.body || !isDynamicSprite(sprite) || !player.body) {
			throw new Error("Could not update monster");
		}

		const distance = Phaser.Math.Distance.BetweenPoints(
			sprite.body.center,
			player.body.center
		);

		// If you reach the target, stop.
		if (distance < 10) {
			sprite.body.stop();
			return;
		}

		if (this.#isStuck) {
			const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
			sprite.scene.physics.moveToObject(
				sprite,
				playerDamageHitbox,
				this.#speed
			);
		}
	}
}

export class Poof implements Behavior {
	#postAttackTime = 1000;
	#particleLifeSpan = 800;
	#confuseTime: number | undefined;
	name: string;

	constructor(
		name: string,
		options?: {
			postAttackTime?: number;
			particleLifeSpan?: number;
			// How long the player stays confused if the spores touch them (in ms).
			// Defaults to config.playerConfusedTime.
			confuseTime?: number;
		}
	) {
		this.name = name;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
		this.#particleLifeSpan =
			options?.particleLifeSpan ?? this.#particleLifeSpan;
		this.#confuseTime = options?.confuseTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		const deathZoneDetector = {
			contains: (x: number, y: number) => {
				// Particle coordinates are global but that was changed around 3.85 to
				// make them local instead (see
				// https://github.com/phaserjs/phaser/issues/6371). If we ever upgrade
				// Phaser, we will need the following adjustments for the emitter
				// position.
				// x += sprite.body.x;
				// y += sprite.body.y;

				// If a particle hits the player, then trigger an effect.
				const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
				const didHit = playerDamageHitbox.body?.hitTest(x, y) ?? false;
				if (didHit) {
					MainEvents.emit(Events.ConfusePlayer, true, this.#confuseTime);
				}
				return didHit;
			},
		};
		const emitter = sprite.scene.add.particles(
			sprite.body.center.x,
			sprite.body.center.y - 5,
			"monsters2",
			{
				frame: [75, 76, 77],
				lifespan: this.#particleLifeSpan,
				speed: { min: 15, max: 55 },
				scale: { start: 1, end: 0.4 },
				emitting: false,
				deathZone: { source: deathZoneDetector, killOnEnter: true },
			}
		);
		emitter.explode(20);
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			emitter?.destroy();
		});
		sprite.once(Events.MonsterDying, () => {
			emitter?.destroy?.();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			emitter?.destroy?.();
		});

		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				goToNextState();
			},
		});
	}
}

export class WindBlast implements Behavior {
	#postAttackTime = 1500;
	#direction: SpriteDirection;
	name: string;

	constructor(
		name: string,
		options: {
			postAttackTime?: number;
			direction: SpriteDirection;
		}
	) {
		this.name = name;
		this.#postAttackTime = options.postAttackTime ?? this.#postAttackTime;
		this.#direction = options.direction;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.data.set("direction", this.#direction);

		sprite.scene.anims.create({
			key: "WindBlast",
			frames: sprite.scene.anims.generateFrameNumbers("wind-power"),
			frameRate: 24,
			showOnStart: true,
			hideOnComplete: true,
		});
		const thinWidth = 5;
		const thickWidth = 24;
		const effectSpeed = 35;
		const effectWidth = (() => {
			switch (this.#direction) {
				case SpriteUp:
				case SpriteDown:
					return thinWidth;
				default:
					return thickWidth;
			}
		})();
		const effectHeight = (() => {
			switch (this.#direction) {
				case SpriteUp:
				case SpriteDown:
					return thickWidth;
				default:
					return thinWidth;
			}
		})();
		const rotation = getRotationFromDirection(SpriteRight, this.#direction);
		const position = getPositionInFrontOfSprite(
			{ width: effectWidth, height: effectHeight },
			sprite.body,
			this.#direction
		);
		const effect = sprite.scene.add.sprite(
			position.x,
			position.y,
			"WindBlast",
			0
		);
		effect.setDepth(config.effectDepth);
		sprite.scene.physics.add.existing(effect);
		effect.setRotation(Phaser.Math.DegToRad(rotation));
		const velocity = sprite.scene.physics.velocityFromAngle(
			rotation,
			effectSpeed
		);
		if (!effect.body || !isDynamicSprite(effect)) {
			throw new Error("Could not update monster");
		}
		effect.body.setSize(effectWidth, effectHeight);
		effect.setOrigin(0.5, 0.5);
		effect.anims.play("WindBlast", true);
		effect.body.setVelocity(velocity.x, velocity.y);

		const player = getPlayerOrThrow();
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		let didHit = false;
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			if (didHit) {
				return;
			}
			if (player.data.get(DataKeys.IsFalling)) {
				return;
			}
			didHit = true;
			player.data.set(DataKeys.IsBeingKnockedBack, true);
			knockBack(sprite.scene, player.body, 300, 200, this.#direction, () => {
				player.data.set(DataKeys.IsBeingKnockedBack, false);
			});
		});

		sprite.once(Events.MonsterDying, () => {
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			effect?.destroy();
		});
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect?.destroy();
			goToNextState();
		});
	}
}

export class LavaExplode implements Behavior {
	#postAttackTime = 1500;
	#particleLifeSpan = 300;
	#hitboxRadius = 25;
	#isConstant = false;
	#damage: number = 1;
	name: string;

	constructor(
		name: string,
		options?: {
			postAttackTime?: number;
			particleLifeSpan?: number;
			hitboxRadius?: number;
			isConstant?: boolean;
			damage?: number;
		}
	) {
		this.name = name;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
		this.#particleLifeSpan =
			options?.particleLifeSpan ?? this.#particleLifeSpan;
		this.#hitboxRadius = options?.hitboxRadius ?? this.#hitboxRadius;
		this.#isConstant = options?.isConstant ?? this.#isConstant;
		this.#damage = options?.damage ?? this.#damage;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		// The invisible circle will be the hitbox and the emitter will be just the
		// visual.
		const circle = sprite.scene.add.zone(
			sprite.body.center.x,
			sprite.body.center.y,
			2,
			2
		);
		sprite.scene.physics.add.existing(circle);
		if (!circle.body || !("setCircle" in circle.body)) {
			throw new Error("Could not create circle");
		}
		circle.body.setCircle(this.#hitboxRadius);
		circle.body.setOffset(-this.#hitboxRadius, -this.#hitboxRadius);
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, circle, () => {
			MainEvents.emit(Events.EnemyHitPlayer, {
				source: sprite,
				damage: this.#damage,
			});
			if (!this.#isConstant) {
				circle?.destroy();
			}
		});

		const emitter = sprite.scene.add.particles(
			sprite.body.center.x,
			sprite.body.center.y - 5,
			"fire-power",
			{
				frame: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
				lifespan: this.#particleLifeSpan,
				speed: { min: 30, max: 90 },
				scale: { start: 0.8, end: 0.2 },
				emitting: false,
			}
		);
		if (this.#isConstant) {
			emitter.start();
		} else {
			emitter.explode(20);
		}
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			circle?.destroy();
			emitter?.destroy();
		});
		sprite.once(Events.MonsterDying, () => {
			circle?.destroy();
			emitter?.destroy?.();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			circle?.destroy();
			emitter?.destroy?.();
		});

		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				circle?.destroy();
				emitter?.destroy?.();
				goToNextState();
			},
		});
	}
}

export class SeekingVine implements Behavior {
	#speed = 50;
	#postAttackTime = 1000;
	name: string;
	#effect: Phaser.GameObjects.Sprite;

	constructor(name: string, speed: number, postAttackTime: number) {
		this.name = name;
		this.#speed = speed;
		this.#postAttackTime = postAttackTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		this.#effect = new Seeker(
			sprite.scene,
			sprite,
			sprite.body.center.x,
			sprite.body.center.y,
			"green-ball",
			0,
			this.#speed
		);

		sprite.once(Events.MonsterDying, () => {
			this.#effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			this.#effect?.destroy();
		});

		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				goToNextState();
			},
		});
	}
}

type SeedResult = "hit-player" | "wilted" | "reflected-hit";

/**
 * Fire seeds one at a time that chase the player. Each seed stops and flashes
 * when it gets close, then dashes at where the player was and wilts, so the
 * player can either sidestep the dash or swing at the seed. Hitting a seed
 * with the sword knocks it back at the monster; if it lands, the remaining
 * seeds wilt and `onReflectHit` is called. Finishes once every seed is gone.
 */
export class SeedVolley implements Behavior {
	name: string;
	#count = 3;
	#delayBetweenSeeds = 550;
	#speed = 90;
	#onReflectHit: (() => void) | undefined;
	#seeds: Seed[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];
	#launched = 0;
	#finished = false;
	#scene: Phaser.Scene | undefined;

	constructor(
		name: string,
		config?: {
			count?: number;
			delayBetweenSeeds?: number;
			speed?: number;
			onReflectHit?: () => void;
		}
	) {
		this.name = name;
		this.#count = config?.count ?? this.#count;
		this.#delayBetweenSeeds =
			config?.delayBetweenSeeds ?? this.#delayBetweenSeeds;
		this.#speed = config?.speed ?? this.#speed;
		this.#onReflectHit = config?.onReflectHit;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		this.#scene = sprite.scene;
		this.#launch(sprite, goToNextState);
		if (this.#count > 1) {
			this.#timers.push(
				sprite.scene.time.addEvent({
					delay: this.#delayBetweenSeeds,
					repeat: this.#count - 2,
					callback: () => this.#launch(sprite, goToNextState),
				})
			);
		}
	}

	cleanUp(): void {
		this.#finished = true;
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#seeds.forEach((seed) => seed.destroy());
		this.#seeds = [];
		this.#scene?.sound.stopByKey("fire-loop");
	}

	#launch(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (this.#finished || this.#launched >= this.#count) {
			return;
		}
		const index = this.#launched;
		this.#launched++;
		const seed = new Seed(sprite.scene, sprite, {
			speed: this.#speed,
			sproutAngle: this.#getSproutAngle(sprite, index),
			onDone: (result) => {
				this.#seeds = this.#seeds.filter((other) => other !== seed);
				if (result === "reflected-hit") {
					this.#onReflectHit?.();
					// Stop launching and wilt the rest so the stun starts right away.
					this.#timers.forEach((timer) => timer.remove());
					this.#timers = [];
					this.#launched = this.#count;
					this.#seeds.forEach((other) => other.wilt());
				}
				this.#finishIfDone(goToNextState);
			},
		});
		this.#seeds.push(seed);
	}

	/**
	 * Seeds sprout on the side of the monster away from the player, fanning
	 * out so they don't overlap.
	 */
	#getSproutAngle(sprite: Phaser.GameObjects.Sprite, index: number): number {
		const spread = [0, -50, 50];
		const center = isDynamicSprite(sprite)
			? sprite.body.center
			: { x: sprite.x, y: sprite.y };
		const player = getPlayerOrThrow().body.center;
		const awayFromPlayer = Phaser.Math.Angle.BetweenPoints(player, center);
		return awayFromPlayer + Phaser.Math.DegToRad(spread[index % spread.length]);
	}

	#finishIfDone(goToNextState: BehaviorCompleteCallback): void {
		if (this.#finished) {
			return;
		}
		if (this.#launched < this.#count || this.#seeds.length > 0) {
			return;
		}
		this.#finished = true;
		this.#scene?.sound.stopByKey("fire-loop");
		goToNextState();
	}
}

/**
 * Shoot a vine at a target (eg: where a LaserSight locked on). If it touches
 * the player, it drags them back to the monster, over any walls, like the
 * player's own Plant Card. Otherwise it retracts.
 */
export class VineLash implements Behavior {
	name: string;
	#targetPosition:
		| { x: number; y: number }
		| (() => { x: number; y: number } | undefined)
		| undefined;
	#length = 220;
	#extendTime = 250;
	#pullSpeed = 260;
	#onCatch: (() => void) | undefined;

	#sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | undefined;
	#segments: Phaser.GameObjects.Image[] = [];
	#tween: Phaser.Tweens.Tween | undefined;
	#timers: Phaser.Time.TimerEvent[] = [];
	#state: "extending" | "pulling" | "retracting" | "done" = "extending";
	#direction = new Phaser.Math.Vector2(1, 0);
	#vineLength = 0;
	#isHoldingPlayer = false;
	#lastSafePosition = new Phaser.Math.Vector2();
	#pullTween: Phaser.Tweens.Tween | undefined;
	#goToNextState: BehaviorCompleteCallback | undefined;

	// Where to leave the player, measured from the monster's center.
	static #holdDistance = 26;
	static #retractTime = 200;
	static #segmentSize = 8;

	constructor(
		name: string,
		config?: {
			targetPosition?:
				{ x: number; y: number } | (() => { x: number; y: number } | undefined);
			length?: number;
			extendTime?: number;
			pullSpeed?: number;
			onCatch?: () => void;
		}
	) {
		this.name = name;
		this.#targetPosition = config?.targetPosition;
		this.#length = config?.length ?? this.#length;
		this.#extendTime = config?.extendTime ?? this.#extendTime;
		this.#pullSpeed = config?.pullSpeed ?? this.#pullSpeed;
		this.#onCatch = config?.onCatch;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		this.#sprite = sprite;
		this.#goToNextState = goToNextState;
		const target =
			(typeof this.#targetPosition === "function"
				? this.#targetPosition()
				: this.#targetPosition) ?? getPlayerOrThrow().body.center;
		this.#direction
			.set(target.x - sprite.body.center.x, target.y - sprite.body.center.y)
			.normalize();
		sprite.scene.sound.play("plant");
		this.#tween = sprite.scene.tweens.addCounter({
			from: 0,
			to: this.#length,
			duration: this.#extendTime,
			onUpdate: (tween) => {
				this.#vineLength = tween.getValue() ?? 0;
			},
			onComplete: () => {
				this.#tween = undefined;
				if (this.#state === "extending") {
					this.#retract();
				}
			},
		});
	}

	update(): void {
		const sprite = this.#sprite;
		if (!sprite?.body) {
			return;
		}
		const start = sprite.body.center;
		const player = getPlayerOrThrow();
		switch (this.#state) {
			case "extending": {
				const tip = this.#getTip();
				this.#drawVine(start, tip);
				const hitbox = getPlayerDamageHitboxOrThrow();
				const line = new Phaser.Geom.Line(start.x, start.y, tip.x, tip.y);
				const bounds = new Phaser.Geom.Rectangle(
					hitbox.body.x,
					hitbox.body.y,
					hitbox.body.width,
					hitbox.body.height
				);
				if (Phaser.Geom.Intersects.LineToRectangle(line, bounds)) {
					this.#catchPlayer();
				}
				return;
			}
			case "pulling":
				this.#drawVine(start, player.body.center);
				return;
			case "retracting":
				this.#drawVine(start, this.#getTip());
				return;
		}
	}

	cleanUp(): void {
		this.#state = "done";
		this.#releasePlayer();
		this.#tween?.remove();
		this.#tween = undefined;
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#clearVine();
	}

	#getTip(): { x: number; y: number } {
		const start = this.#sprite?.body.center ?? { x: 0, y: 0 };
		return {
			x: start.x + this.#direction.x * this.#vineLength,
			y: start.y + this.#direction.y * this.#vineLength,
		};
	}

	/**
	 * Drag the player to a spot next to the monster. This moves them by
	 * position rather than velocity so they always stop exactly there.
	 */
	#catchPlayer(): void {
		const sprite = this.#sprite;
		if (!sprite) {
			return;
		}
		this.#state = "pulling";
		this.#tween?.remove();
		this.#tween = undefined;
		const player = getPlayerOrThrow();
		this.#lastSafePosition.set(player.x, player.y);
		this.#isHoldingPlayer = true;
		MainEvents.emit(Events.StunPlayer, true);
		// Like the Plant Card, this lets the player pass over walls.
		player.data.set(DataKeys.IsPlantCardGrappleActive, true);
		player.body.stop();
		sprite.scene.cameras.main.shake(150, 0.004);
		this.#onCatch?.();

		const monsterCenter = sprite.body.center;
		const away = new Phaser.Math.Vector2(
			player.body.center.x - monsterCenter.x,
			player.body.center.y - monsterCenter.y
		);
		away.normalize();
		const holdCenter = this.#findOpenSpot(player, {
			x: monsterCenter.x + away.x * VineLash.#holdDistance,
			y: monsterCenter.y + away.y * VineLash.#holdDistance,
		});
		// The tween moves the sprite, whose position is not its body's center.
		const bodyOffset = {
			x: player.body.center.x - player.x,
			y: player.body.center.y - player.y,
		};
		const pullDistance = Phaser.Math.Distance.BetweenPoints(
			player.body.center,
			holdCenter
		);
		this.#pullTween = sprite.scene.tweens.add({
			targets: player,
			x: holdCenter.x - bodyOffset.x,
			y: holdCenter.y - bodyOffset.y,
			duration: Math.max(50, (pullDistance / this.#pullSpeed) * 1000),
			ease: "Sine.easeIn",
			onUpdate: () => {
				// Don't let anything else move the player during the pull.
				player.body.setVelocity(0, 0);
			},
			onComplete: () => {
				this.#pullTween = undefined;
				this.#releasePlayer();
				this.#finish();
			},
		});
	}

	/**
	 * The open spot nearest to `preferred` where the player's body would not
	 * be inside a wall (eg: if the monster is standing next to one).
	 */
	#findOpenSpot(
		player: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		preferred: { x: number; y: number }
	): { x: number; y: number } {
		const layers = [
			TilemapLayer.get("Background"),
			TilemapLayer.get("Stuff"),
		].filter((layer) => layer !== undefined);
		const { width, height } = player.body;
		const isOpen = (point: { x: number; y: number }) =>
			layers.every(
				(layer) =>
					layer.getTilesWithinWorldXY(
						point.x - width / 2,
						point.y - height / 2,
						width,
						height,
						{ isColliding: true }
					).length === 0
			);
		const steps = 16;
		for (let radius = 0; radius <= 64; radius += 8) {
			for (let step = 0; step < (radius === 0 ? 1 : steps); step++) {
				const angle = (step / steps) * Math.PI * 2;
				const point = {
					x: preferred.x + Math.cos(angle) * radius,
					y: preferred.y + Math.sin(angle) * radius,
				};
				if (isOpen(point)) {
					return point;
				}
			}
		}
		return preferred;
	}

	#releasePlayer(): void {
		if (!this.#isHoldingPlayer) {
			return;
		}
		this.#isHoldingPlayer = false;
		this.#pullTween?.remove();
		this.#pullTween = undefined;
		const player = getPlayerOrThrow();
		player.body.stop();
		player.data.set(DataKeys.IsPlantCardGrappleActive, false);
		// If the player ends up inside a wall, put them back where they were.
		const layers = [TilemapLayer.get("Background"), TilemapLayer.get("Stuff")];
		if (
			layers.some((layer) => layer && isSpriteInsideSolidTile(player, layer))
		) {
			player.setPosition(this.#lastSafePosition.x, this.#lastSafePosition.y);
		}
		MainEvents.emit(Events.StunPlayer, false);
	}

	#retract(): void {
		const sprite = this.#sprite;
		if (!sprite) {
			return;
		}
		this.#state = "retracting";
		this.#tween = sprite.scene.tweens.addCounter({
			from: this.#vineLength,
			to: 0,
			duration: VineLash.#retractTime,
			onUpdate: (tween) => {
				this.#vineLength = tween.getValue() ?? 0;
			},
			onComplete: () => {
				this.#tween = undefined;
				this.#finish();
			},
		});
	}

	#finish(): void {
		if (this.#state === "done") {
			return;
		}
		this.#state = "done";
		this.#clearVine();
		this.#goToNextState?.();
	}

	#drawVine(
		start: { x: number; y: number },
		end: { x: number; y: number }
	): void {
		const sprite = this.#sprite;
		if (!sprite) {
			return;
		}
		this.#clearVine();
		const length = Phaser.Math.Distance.BetweenPoints(start, end);
		const angle = Phaser.Math.Angle.BetweenPoints(start, end);
		const count = Math.floor(length / VineLash.#segmentSize);
		for (let i = 0; i < count; i++) {
			const distance = i * VineLash.#segmentSize;
			const segment = sprite.scene.add.image(
				start.x + Math.cos(angle) * distance,
				start.y + Math.sin(angle) * distance,
				"plant-power"
			);
			segment.setRotation(angle);
			segment.setDepth(config.effectDepth);
			this.#segments.push(segment);
		}
	}

	#clearVine(): void {
		this.#segments.forEach((segment) => segment.destroy());
		this.#segments = [];
	}
}

/**
 * Roots tunnel from the monster toward the player (under walls), marking
 * each spot they will burst from, then thorns erupt there. The line is aimed
 * when the attack starts so the player can step out of it.
 */
export class RootEruption implements Behavior {
	name: string;
	#count = 14;
	#spacing = 16;
	#stepTime = 70;
	#warnTime = 700;
	#radius = 9;
	#color = 0x5aa02c;
	#angleOffsets = [0];
	#appearance: "thorns" | "fire" = "thorns";

	#effects: Phaser.GameObjects.GameObject[] = [];
	#tweens: Phaser.Tweens.Tween[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];

	constructor(
		name: string,
		config?: {
			count?: number;
			spacing?: number;
			// Time between each marker appearing along the line.
			stepTime?: number;
			// How long each marker shows before thorns burst from it.
			warnTime?: number;
			radius?: number;
			color?: number;
			// One line per offset, in degrees away from the player.
			angleOffsets?: number[];
			// What bursts out of the ground.
			appearance?: "thorns" | "fire";
		}
	) {
		this.name = name;
		this.#count = config?.count ?? this.#count;
		this.#spacing = config?.spacing ?? this.#spacing;
		this.#stepTime = config?.stepTime ?? this.#stepTime;
		this.#warnTime = config?.warnTime ?? this.#warnTime;
		this.#radius = config?.radius ?? this.#radius;
		this.#color = config?.color ?? this.#color;
		this.#angleOffsets = config?.angleOffsets ?? this.#angleOffsets;
		this.#appearance = config?.appearance ?? this.#appearance;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.body.stop();
		const start = {
			x: sprite.body.center.x,
			y: sprite.body.center.y,
		};
		const room = getActiveRoom();
		const player = getPlayerOrThrow().body.center;
		const baseAngle = Phaser.Math.Angle.BetweenPoints(start, player);
		this.#angleOffsets.forEach((offset) => {
			const angle = baseAngle + Phaser.Math.DegToRad(offset);
			for (let i = 0; i < this.#count; i++) {
				const distance = this.#spacing * (i + 1);
				const point = {
					x: start.x + Math.cos(angle) * distance,
					y: start.y + Math.sin(angle) * distance,
				};
				if (room && !this.#isInsideRoomWalls(point, room)) {
					break;
				}
				this.#timers.push(
					sprite.scene.time.addEvent({
						delay: this.#stepTime * i,
						callback: () => this.#warn(sprite, point),
					})
				);
			}
		});
		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: this.#stepTime * this.#count + this.#warnTime + 400,
				callback: () => {
					this.cleanUp();
					goToNextState();
				},
			})
		);
	}

	cleanUp(): void {
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#tweens.forEach((tween) => tween.remove());
		this.#tweens = [];
		this.#effects.forEach((effect) => effect.destroy());
		this.#effects = [];
	}

	#warn(sprite: Phaser.GameObjects.Sprite, point: { x: number; y: number }) {
		const marker = sprite.scene.add.graphics();
		// On the ground, under the player and monsters.
		marker.setDepth(config.playerDepth - 1);
		this.#effects.push(marker);
		this.#dirt(sprite.scene, point, 2);
		this.#tweens.push(
			sprite.scene.tweens.addCounter({
				from: 0,
				to: 1,
				duration: this.#warnTime,
				onUpdate: (tween) => {
					const progress = tween.getValue() ?? 0;
					const pulse =
						0.5 + 0.5 * Math.sin(progress * progress * Math.PI * 10);
					marker.clear();
					marker.fillStyle(this.#color, 0.15 + 0.25 * progress);
					marker.fillCircle(point.x, point.y, this.#radius);
					marker.lineStyle(1, this.#color, 0.4 + 0.6 * pulse);
					marker.strokeCircle(point.x, point.y, this.#radius);
				},
				onComplete: () => {
					marker.destroy();
					this.#burst(sprite, point);
				},
			})
		);
	}

	#burst(sprite: Phaser.GameObjects.Sprite, point: { x: number; y: number }) {
		if (this.#appearance === "fire") {
			this.#flame(sprite.scene, point);
		} else {
			this.#thorns(sprite.scene, point);
		}
		const hitbox = getPlayerDamageHitboxOrThrow();
		const bounds = new Phaser.Geom.Rectangle(
			hitbox.body.x,
			hitbox.body.y,
			hitbox.body.width,
			hitbox.body.height
		);
		const area = new Phaser.Geom.Circle(point.x, point.y, this.#radius);
		if (Phaser.Geom.Intersects.CircleToRectangle(area, bounds)) {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
		}
	}

	#thorns(scene: Phaser.Scene, point: { x: number; y: number }) {
		const effect = scene.add.graphics();
		effect.setDepth(config.effectDepth);
		this.#effects.push(effect);
		this.#dirt(scene, point, 5);
		this.#tweens.push(
			scene.tweens.addCounter({
				from: 0,
				to: 1,
				duration: 250,
				onUpdate: (tween) => {
					const progress = tween.getValue() ?? 0;
					// Thorns: spikes that shoot up and then fade.
					const height = this.#radius * 1.6 * Math.sin(progress * Math.PI);
					effect.clear();
					effect.fillStyle(this.#color, 1 - progress * 0.5);
					[-6, 0, 6].forEach((offsetX, index) => {
						const spikeHeight = index === 1 ? height : height * 0.7;
						effect.fillTriangle(
							point.x + offsetX - 3,
							point.y + 4,
							point.x + offsetX + 3,
							point.y + 4,
							point.x + offsetX,
							point.y + 4 - spikeHeight
						);
					});
				},
				onComplete: () => effect.destroy(),
			})
		);
	}

	#flame(scene: Phaser.Scene, point: { x: number; y: number }) {
		this.#dirt(scene, point, 4);
		const effect = scene.add.sprite(point.x, point.y - 4, "fire-power", 0);
		effect.setDepth(config.effectDepth);
		effect.setScale((this.#radius * 2.4) / effect.width);
		this.#effects.push(effect);
		effect.anims.play("fire-power-right", true);
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect.destroy();
		});
	}

	#isInsideRoomWalls(
		point: { x: number; y: number },
		room: Phaser.Types.Tilemaps.TiledObject
	): boolean {
		// Rooms include their outer walls, which are one tile thick.
		const wall = 16;
		return (
			room.x !== undefined &&
			room.y !== undefined &&
			room.width !== undefined &&
			room.height !== undefined &&
			point.x >= room.x + wall &&
			point.x <= room.x + room.width - wall &&
			point.y >= room.y + wall &&
			point.y <= room.y + room.height - wall
		);
	}

	#dirt(scene: Phaser.Scene, point: { x: number; y: number }, count: number) {
		const emitter = scene.add.particles(point.x, point.y, "monster_explode1", {
			frame: [1, 2, 3],
			lifespan: 350,
			speed: { min: 10, max: 40 },
			angle: { min: 200, max: 340 },
			scale: { start: 0.35, end: 0 },
			tint: this.#appearance === "fire" ? 0xff6a00 : 0x8a6a3a,
			emitting: false,
		});
		emitter.setDepth(config.effectDepth);
		emitter.explode(count);
		emitter.once(Phaser.GameObjects.Particles.Events.COMPLETE, () => {
			emitter?.destroy();
		});
	}
}

class Seed extends Phaser.Physics.Arcade.Sprite {
	#monster: Phaser.GameObjects.Sprite;
	#speed: number;
	#onDone: (result: SeedResult) => void;
	#state:
		"sprouting" | "seeking" | "windup" | "dashing" | "returning" | "done" =
		"sprouting";
	#sproutAngle: number;
	#seekTime = 0;
	#dashStart = new Phaser.Math.Vector2();
	#baseScale = { x: 1, y: 1 };
	#timers: Phaser.Time.TimerEvent[] = [];
	#colliders: Phaser.Physics.Arcade.Collider[] = [];
	#onLeavingRoom = () => this.destroy();

	// Seeks the player for this long before giving up and wilting.
	static maxSeekTime = 7000;
	// How far from the monster a seed pops out to, and how long it hovers
	// there before chasing the player. It can't hurt or be hit until then.
	static sproutDistance = 32;
	static sproutTime = 300;
	static hoverTime = 400;
	static windupDistance = 50;
	static windupTime = 800;
	static dashSpeed = 200;
	static dashDistance = 100;
	static returnSpeed = 260;

	constructor(
		scene: Phaser.Scene,
		monster: Phaser.GameObjects.Sprite,
		options: {
			speed: number;
			sproutAngle: number;
			onDone: (result: SeedResult) => void;
		}
	) {
		const start = isDynamicSprite(monster)
			? monster.body.center
			: { x: monster.x, y: monster.y };
		super(scene, start.x, start.y, "green-ball", 0);
		this.#monster = monster;
		this.#speed = options.speed;
		this.#onDone = options.onDone;
		this.#sproutAngle = options.sproutAngle;
		this.addToDisplayList();
		this.addToUpdateList();
		this.#init();
	}

	#init(): void {
		this.scene.anims.create({
			key: "green-ball",
			frames: this.anims.generateFrameNumbers("green-ball"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		this.scene.physics.add.existing(this);
		this.setDepth(config.effectDepth);
		this.anims.play({ key: "green-ball", repeat: -1 }, true);
		if (!isDynamicSprite(this)) {
			throw new Error("Could not create seed");
		}
		this.scene.sound.play("fire-loop");
		this.setDisplaySize(this.body.width * 0.8, this.body.height * 0.8);
		this.body.setSize(this.body.width * 0.5, this.body.height * 0.5);
		this.#baseScale = { x: this.scaleX, y: this.scaleY };

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		this.#colliders.push(
			this.scene.physics.add.overlap(playerDamageHitbox, this, () => {
				if (!this.#isDangerous()) {
					return;
				}
				MainEvents.emit(Events.EnemyHitPlayer, {
					source: this.#monster,
					damage: 1,
				});
				this.#finish("hit-player");
			})
		);

		const sword = getPhysicsSpriteOrThrow("sword");
		this.#colliders.push(
			this.scene.physics.add.overlap(sword, this, () => {
				if (!sword.data.get(DataKeys.SwordAttackActive)) {
					return;
				}
				if (!this.#isDangerous()) {
					return;
				}
				this.#reflect();
			})
		);

		MainEvents.once(Events.LeavingRoom, this.#onLeavingRoom);
		this.#sprout();
	}

	/**
	 * Pop out of the monster to a spot beside it and hover there, so the seed
	 * is clearly its own thing before it starts chasing the player.
	 */
	#sprout(): void {
		const target = {
			x: this.x + Math.cos(this.#sproutAngle) * Seed.sproutDistance,
			y: this.y + Math.sin(this.#sproutAngle) * Seed.sproutDistance,
		};
		this.setScale(0);
		this.scene.tweens.add({
			targets: this,
			x: target.x,
			y: target.y,
			scaleX: this.#baseScale.x,
			scaleY: this.#baseScale.y,
			duration: Seed.sproutTime,
			ease: "Back.easeOut",
		});
		this.#timers.push(
			this.scene.time.addEvent({
				delay: Seed.sproutTime + Seed.hoverTime,
				callback: () => {
					if (this.#state === "sprouting") {
						this.#state = "seeking";
					}
				},
			})
		);
	}

	preUpdate(time: number, delta: number): void {
		super.preUpdate(time, delta);
		if (!this.body || !isDynamicSprite(this)) {
			return;
		}
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		switch (this.#state) {
			case "seeking":
				this.#seekTime += delta;
				if (this.#seekTime > Seed.maxSeekTime) {
					this.wilt();
					return;
				}
				this.scene.physics.moveToObject(this, playerDamageHitbox, this.#speed);
				if (
					Phaser.Math.Distance.BetweenPoints(
						this.body.center,
						playerDamageHitbox.body.center
					) <= Seed.windupDistance
				) {
					this.#windUp();
				}
				return;
			case "dashing":
				if (
					Phaser.Math.Distance.BetweenPoints(
						this.body.center,
						this.#dashStart
					) >= Seed.dashDistance
				) {
					this.wilt();
				}
				return;
			case "returning": {
				const monster = this.#monster;
				if (!monster.active || !monster.body) {
					this.wilt();
					return;
				}
				const target = isDynamicSprite(monster)
					? monster.body.center
					: { x: monster.x, y: monster.y };
				this.scene.physics.moveTo(this, target.x, target.y, Seed.returnSpeed);
				if (Phaser.Math.Distance.BetweenPoints(this.body.center, target) < 12) {
					this.#hitMonster();
				}
				return;
			}
		}
	}

	/**
	 * Shrink away harmlessly.
	 */
	wilt(): void {
		if (this.#state === "done" || !this.body || !isDynamicSprite(this)) {
			return;
		}
		this.#state = "done";
		this.#clearTimers();
		this.body.stop();
		this.body.enable = false;
		this.setTint(0x6b5a2a);
		this.scene.tweens.add({
			targets: this,
			alpha: 0,
			scaleX: this.#baseScale.x * 0.3,
			scaleY: this.#baseScale.y * 0.3,
			duration: 300,
			onComplete: () => this.#finish("wilted"),
		});
	}

	destroy(fromScene?: boolean): void {
		this.#clearTimers();
		this.#colliders.forEach((collider) => collider.destroy());
		this.#colliders = [];
		MainEvents.off(Events.LeavingRoom, this.#onLeavingRoom);
		this.scene?.tweens.killTweensOf(this);
		super.destroy(fromScene);
	}

	#isDangerous(): boolean {
		return (
			this.#state === "seeking" ||
			this.#state === "windup" ||
			this.#state === "dashing"
		);
	}

	/**
	 * Stop and flash, aiming at where the player is now, then dash there.
	 */
	#windUp(): void {
		if (!this.body || !isDynamicSprite(this)) {
			return;
		}
		this.#state = "windup";
		this.body.stop();
		const target = getPlayerDamageHitboxOrThrow().body.center;
		const direction = new Phaser.Math.Vector2(
			target.x - this.body.center.x,
			target.y - this.body.center.y
		).normalize();

		let isFlashOn = false;
		this.#timers.push(
			this.scene.time.addEvent({
				delay: 70,
				loop: true,
				callback: () => {
					isFlashOn = !isFlashOn;
					if (isFlashOn) {
						this.setTintFill(0xffffff);
					} else {
						this.clearTint();
					}
				},
			})
		);
		this.scene.tweens.add({
			targets: this,
			scaleX: this.#baseScale.x * 1.3,
			scaleY: this.#baseScale.y * 1.3,
			duration: Seed.windupTime / 2,
			yoyo: true,
		});
		this.#timers.push(
			this.scene.time.addEvent({
				delay: Seed.windupTime,
				callback: () => this.#dash(direction),
			})
		);
	}

	#dash(direction: Phaser.Math.Vector2): void {
		if (this.#state !== "windup" || !this.body || !isDynamicSprite(this)) {
			return;
		}
		this.#clearTimers();
		this.clearTint();
		this.#state = "dashing";
		this.#dashStart.set(this.body.center.x, this.body.center.y);
		this.body.setVelocity(
			direction.x * Seed.dashSpeed,
			direction.y * Seed.dashSpeed
		);
	}

	/**
	 * Knocked back by the sword: fly back at the monster.
	 */
	#reflect(): void {
		this.#state = "returning";
		this.#clearTimers();
		this.scene.tweens.killTweensOf(this);
		this.setScale(this.#baseScale.x * 1.2, this.#baseScale.y * 1.2);
		this.setTintFill(0xffffff);
		this.scene.sound.play("hit");
		this.#timers.push(
			this.scene.time.addEvent({
				delay: 80,
				callback: () => this.setTint(0xfff27a),
			})
		);
	}

	#hitMonster(): void {
		this.#state = "done";
		const center = this.body?.center ?? { x: this.x, y: this.y };
		this.scene.anims.create({
			key: "fire-power",
			frames: this.anims.generateFrameNumbers("fire-power"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
		});
		const effect = this.scene.add.sprite(center.x, center.y, "fire-power", 0);
		effect.setDepth(config.effectDepth);
		effect.anims.play("fire-power", true);
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			effect.destroy();
		});
		this.scene.sound.play("rock-destroy");
		this.scene.cameras.main.shake(200, 0.004);
		this.#finish("reflected-hit");
	}

	#finish(result: SeedResult): void {
		this.#state = "done";
		this.#onDone(result);
		this.destroy();
	}

	#clearTimers(): void {
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
	}
}

export class SummonCircle implements Behavior {
	#speed = 1;
	name: string;
	effects: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] = [];
	#sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody;
	#createMonster: (
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) => Phaser.GameObjects.Sprite = (scene, enemyManager, x, y) => {
		return new MountainMonster(scene, enemyManager, x, y);
	};

	constructor(
		name: string,
		config?: {
			enemiesToSpawn?: number;
			maxSpawnedEnemies?: number;
			createMonster: (
				scene: Phaser.Scene,
				enemyManager: EnemyManager,
				x: number,
				y: number
			) => Phaser.GameObjects.Sprite;
		}
	) {
		this.name = name;
		if (config?.createMonster) {
			this.#createMonster = config.createMonster;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		this.#sprite = sprite;
		sprite.scene.anims.create({
			key: "fire-power",
			frames: sprite.anims.generateFrameNumbers("fire-power"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});

		const existingEffects: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] =
			this.#sprite.data.get("SummonCircle")?.effects ?? [];
		existingEffects.forEach((effect) => {
			if (!isDynamicSprite(effect)) {
				return;
			}
			effect.destroy();
		});
		this.#sprite.data.remove("SummonCircle");

		const numberOfEffects = 6;
		for (let x = 0; x < numberOfEffects; x += 1) {
			sprite.scene.time.addEvent({
				delay: 450 * x,
				callback: () => {
					if (!sprite.body || !isDynamicSprite(sprite)) {
						return;
					}
					this.effects.push(this.createEffect(sprite, enemyManager));
					Phaser.Actions.PlaceOnCircle(
						this.effects,
						new Phaser.Geom.Circle(
							sprite.body.center.x,
							sprite.body.center.y,
							40
						)
					);
				},
			});
		}

		sprite.scene.time.addEvent({
			delay: 450 * (numberOfEffects + 1),
			callback: () => {
				this.#sprite?.data?.set("SummonCircle", { effects: this.effects });

				goToNextState();
			},
		});
	}

	createEffect(sprite: Phaser.GameObjects.Sprite, enemyManager: EnemyManager) {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		const monster = this.#createMonster(
			sprite.scene,
			enemyManager,
			sprite.body.x + 5,
			sprite.body.y + sprite.body.height
		);
		enemyManager.enemies.add(monster);
		sprite.once(Events.MonsterDying, () => {
			monster?.emit(Events.MonsterKillRequest);
		});
		MainEvents.once(Events.LeavingRoom, () => {
			monster?.emit(Events.MonsterKillRequest);
		});
		if (!isDynamicSprite(monster)) {
			throw new Error("Could not update monster");
		}

		return monster;
	}

	update(): void {
		Phaser.Actions.RotateAroundDistance(
			this.effects,
			this.#sprite.body.center,
			Phaser.Math.DegToRad(this.#speed),
			40
		);
	}
}

/**
 * Move toward the player (or `targetPosition`) for `postAttackTime`.
 * `targetPosition` can be a function, which is called when the dash starts
 * (eg: to aim where an earlier node decided).
 *
 * Normally this stops early if the sprite reaches the target or runs into
 * something; `doNotStop` makes it keep moving in the same direction instead.
 *
 * With `stopOnWall`, the dash ends as soon as the sprite runs into a wall in
 * the direction it is moving and reports success. If it never hits a wall
 * before `postAttackTime` it reports failure. This lets a tree react to the
 * sprite crashing.
 */
export class DashTowardPlayer implements Behavior {
	#speed = 90;
	#postAttackTime = 900;
	#previousDistance: number;
	#doNotStop: boolean = false;
	#stopOnWall: boolean = false;
	#finishOnArrival: boolean = false;
	#getTargetPosition: () => { x: number; y: number } | undefined;
	#targetPosition: { x: number; y: number } | undefined = undefined;
	#dashVelocity: { x: number; y: number } = { x: 0, y: 0 };
	#overlap: Phaser.Physics.Arcade.Collider | undefined;
	#timer: Phaser.Time.TimerEvent | undefined;
	#isFinished = false;
	name: string;

	constructor(
		name: string,
		options?: {
			speed?: number;
			postAttackTime?: number;
			doNotStop?: boolean;
			stopOnWall?: boolean;
			// Finish as soon as the target is reached rather than waiting out
			// `postAttackTime` (which becomes a time limit).
			finishOnArrival?: boolean;
			targetPosition?:
				{ x: number; y: number } | (() => { x: number; y: number } | undefined);
		}
	) {
		this.name = name;
		this.#speed = options?.speed ?? this.#speed;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
		const targetPosition = options?.targetPosition;
		this.#getTargetPosition =
			typeof targetPosition === "function"
				? targetPosition
				: () => targetPosition;
		this.#doNotStop = options?.doNotStop ?? false;
		this.#stopOnWall = options?.stopOnWall ?? false;
		this.#finishOnArrival = options?.finishOnArrival ?? false;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const player = getPlayerOrThrow();
		this.#targetPosition = this.#getTargetPosition();
		sprite.scene.physics.moveToObject(
			sprite,
			this.#targetPosition ?? player,
			this.#speed
		);
		// Remember the direction we started moving because running into a wall
		// will change the velocity.
		this.#dashVelocity = {
			x: sprite.body.velocity.x,
			y: sprite.body.velocity.y,
		};

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		this.#overlap = sprite.scene.physics.add.overlap(
			playerDamageHitbox,
			sprite,
			() => {
				MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			}
		);

		this.#timer = sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				this.#timer = undefined;
				this.#finish(sprite, goToNextState, !this.#stopOnWall);
			},
		});
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		if (!isDynamicSprite(sprite) || !player.body) {
			throw new Error("Could not update monster");
		}
		if (this.#isFinished) {
			return;
		}

		if (this.#stopOnWall && this.#isBlockedInDashDirection(sprite)) {
			this.#finish(sprite, goToNextState, true);
			return;
		}

		const distance = Phaser.Math.Distance.BetweenPoints(
			sprite.body.center,
			this.#targetPosition ?? playerDamageHitbox.body.center
		);

		// If you hit a wall, the direction will change as moveToObject tries to
		// slide around it. We want to stop in that case so we check to see if the
		// distance isn't getting closer.
		if (
			!this.#doNotStop &&
			this.#previousDistance &&
			distance > this.#previousDistance
		) {
			sprite.body.stop();
			if (this.#finishOnArrival) {
				this.#finish(sprite, goToNextState, true);
			}
			return;
		}

		// If you reach the target, stop.
		if (distance < 5 && !this.#doNotStop) {
			sprite.body.stop();
			if (this.#finishOnArrival) {
				this.#finish(sprite, goToNextState, true);
			}
			return;
		}

		this.#previousDistance = distance;
	}

	#isBlockedInDashDirection(
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
	): boolean {
		const blocked = sprite.body.blocked;
		const velocity = this.#dashVelocity;
		return (
			(velocity.x < 0 && blocked.left) ||
			(velocity.x > 0 && blocked.right) ||
			(velocity.y < 0 && blocked.up) ||
			(velocity.y > 0 && blocked.down)
		);
	}

	#finish(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		success: boolean
	): void {
		if (this.#isFinished) {
			return;
		}
		this.#isFinished = true;
		if (isDynamicSprite(sprite)) {
			sprite.body.stop();
		}
		goToNextState(success);
	}

	cleanUp(): void {
		this.#isFinished = true;
		this.#timer?.remove();
		this.#timer = undefined;
		this.#overlap?.destroy();
		this.#overlap = undefined;
	}
}

export class FireBeam implements Behavior {
	#speed = 50;
	#postAttackTime = 400;
	#telegraphDelay = 1400;
	#maxLength = 500;
	#minLength: number | undefined = undefined;
	#width: number = 10;
	#glowColor = 0xf71000;
	#color = 0xf54e42;
	#damage: number = 2;
	name: string;

	#fadeOutTimer: Phaser.Time.TimerEvent | undefined;
	#fadeInTween: Phaser.Tweens.Tween | undefined;
	#outerGlow: Phaser.GameObjects.Line | undefined;
	#effect: Phaser.GameObjects.Line | undefined;
	#scene: Phaser.Scene;

	constructor(
		name: string,
		options?: {
			speed?: number;
			postAttackTime?: number;
			color?: number;
			maxLength?: number;
			minLength?: number;
			width?: number;
			damage?: number;
		}
	) {
		this.name = name;
		this.#speed = options?.speed ?? this.#speed;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
		this.#color = options?.color ?? this.#color;
		this.#maxLength = options?.maxLength ?? this.#maxLength;
		this.#minLength = options?.minLength ?? this.#minLength;
		this.#width = options?.width ?? this.#width;
		this.#damage = options?.damage ?? this.#damage;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		this.#scene = sprite.scene;
		const player = getPlayerOrThrow();
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		if (!player.body) {
			throw new Error("Could not update monster");
		}
		const start = {
			x: sprite.body.center.x,
			y: sprite.body.center.y,
		};
		const originalTarget = {
			x: player.body.center.x,
			y: player.body.center.y,
		};
		const target = getLimitedEndPoint({
			startX: start.x,
			startY: start.y,
			endX: originalTarget.x,
			endY: originalTarget.y,
			maxLength: this.#maxLength,
			minLength: this.#minLength,
		});

		// Make an outer glow
		this.#outerGlow = sprite.scene.add.line(
			0,
			0,
			start.x,
			start.y,
			target.x,
			target.y,
			this.#glowColor
		);
		this.#outerGlow.setOrigin(0);
		this.#outerGlow.setAlpha(0);
		const outerGlowAdjustment = 1.7;
		this.#outerGlow.setLineWidth(this.#width * outerGlowAdjustment);

		this.#effect = sprite.scene.add.line(
			0,
			0,
			start.x,
			start.y,
			target.x,
			target.y,
			this.#color
		);
		this.#effect.setOrigin(0);
		this.#effect.setAlpha(0);

		const scene = sprite.scene;

		this.#fadeInTween = scene.tweens.add({
			targets: [this.#effect, this.#outerGlow],
			alpha: 1,
			duration: this.#telegraphDelay,
			onUpdate: (tween) => {
				// Scale the beam width as it builds strength.
				this.#effect?.setLineWidth(this.#width * tween.totalProgress);
				this.#outerGlow?.setLineWidth(
					this.#width * tween.totalProgress * outerGlowAdjustment
				);
			},
			onComplete: () => {
				// Flash line at full power.
				scene.tweens.add({
					targets: this.#effect,
					strokeColor: 0xffffff,
					duration: 30,
					yoyo: true,
					repeat: 1,
				});

				scene.cameras.main.shake(500, 0.02);
				vibrate(sprite.scene, 2, 500);

				// This cannot test collision with the line because we cannot use a
				// diagonal line in arcade physics.
				const distance = distanceToLine(
					{ x: player.x, y: player.y },
					start,
					target
				);
				const angle = Phaser.Math.Angle.Between(
					start.x,
					start.y,
					target.x,
					target.y
				);
				// If player is close enough to the laser line...
				if (distance < 25) {
					// Check if player is actually in the beam's path (and not behind the source).
					const playerAngle = Phaser.Math.Angle.Between(
						start.x,
						start.y,
						player.x,
						player.y
					);
					const angleDiff = Math.abs(
						Phaser.Math.Angle.Wrap(playerAngle - angle)
					);

					if (angleDiff < Math.PI / 2) {
						MainEvents.emit(Events.EnemyHitPlayer, {
							source: sprite,
							damage: this.#damage,
						});
					}
				}

				this.#fadeOutTimer = scene.time.addEvent({
					delay: 300,
					callback: () => {
						this.#endBeam(() => {
							this.#effect?.destroy();
							this.#outerGlow?.destroy();
							this.#scene.time.addEvent({
								delay: this.#postAttackTime,
								callback: () => {
									goToNextState();
								},
							});
						});
					},
				});
			},
		});
	}

	#endBeam(onComplete: () => void) {
		// Fade the beam out again.
		this.#scene.tweens.add({
			targets: [this.#effect, this.#outerGlow],
			alpha: 0,
			onUpdate: (tween) => {
				this.#effect?.setLineWidth(this.#width * (1 - tween.totalProgress));
				this.#outerGlow?.setLineWidth(this.#width * (1 - tween.totalProgress));
			},
			duration: 150,
			onComplete,
		});
	}

	cleanUp() {
		this.#fadeInTween?.destroy();
		this.#fadeOutTimer?.destroy();
		this.#endBeam(() => {
			this.#effect?.destroy();
			this.#outerGlow?.destroy();
		});
	}
}

/**
 * A ring that spreads along the ground from the monster and hurts the player
 * once as it passes. Ends when the ring reaches full size.
 */
export class Shockwave implements Behavior {
	name: string;
	#radius = 48;
	#duration = 250;
	#color = 0xc8a070;
	#damage = 1;
	#warnTime = 0;
	#effect: Phaser.GameObjects.Graphics | undefined;
	#tween: Phaser.Tweens.Tween | undefined;

	constructor(
		name: string,
		config?: {
			// How far the ring reaches from the monster's center.
			radius?: number;
			duration?: number;
			color?: number;
			damage?: number;
			// Outline the area the ring will cover for this long first, so the
			// player knows how far to go.
			warnTime?: number;
		}
	) {
		this.name = name;
		this.#radius = config?.radius ?? this.#radius;
		this.#duration = config?.duration ?? this.#duration;
		this.#color = config?.color ?? this.#color;
		this.#damage = config?.damage ?? this.#damage;
		this.#warnTime = config?.warnTime ?? this.#warnTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const effect = sprite.scene.add.graphics();
		// On the ground, under the player and monsters.
		effect.setDepth(config.playerDepth - 1);
		this.#effect = effect;
		if (this.#warnTime <= 0) {
			this.#blast(sprite, effect, goToNextState);
			return;
		}
		this.#tween = sprite.scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: this.#warnTime,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				// Pulse faster as the blast nears.
				const pulse = 0.5 + 0.5 * Math.sin(progress * progress * Math.PI * 12);
				const { x, y } = sprite.body.center;
				effect.clear();
				effect.fillStyle(this.#color, 0.08 + 0.12 * progress);
				effect.fillCircle(x, y, this.#radius);
				effect.lineStyle(1, this.#color, 0.4 + 0.6 * pulse);
				effect.strokeCircle(x, y, this.#radius);
			},
			onComplete: () => {
				this.#blast(sprite, effect, goToNextState);
			},
		});
	}

	#blast(
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		effect: Phaser.GameObjects.Graphics,
		goToNextState: BehaviorCompleteCallback
	): void {
		const center = { x: sprite.body.center.x, y: sprite.body.center.y };
		let hasHitPlayer = false;
		this.#tween = sprite.scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: this.#duration,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				const radius = this.#radius * Phaser.Math.Easing.Cubic.Out(progress);
				effect.clear();
				effect.fillStyle(this.#color, 0.25 * (1 - progress));
				effect.fillCircle(center.x, center.y, radius);
				effect.lineStyle(3, this.#color, 1 - progress * 0.6);
				effect.strokeCircle(center.x, center.y, radius);

				if (hasHitPlayer) {
					return;
				}
				const hitbox = getPlayerDamageHitboxOrThrow();
				const distance = Phaser.Math.Distance.BetweenPoints(
					center,
					hitbox.body.center
				);
				const hitboxSize = Math.max(
					hitbox.body.halfWidth,
					hitbox.body.halfHeight
				);
				if (distance <= radius + hitboxSize) {
					hasHitPlayer = true;
					MainEvents.emit(Events.EnemyHitPlayer, {
						source: sprite,
						damage: this.#damage,
					});
				}
			},
			onComplete: () => {
				this.#tween = undefined;
				this.#removeEffect();
				goToNextState();
			},
		});
	}

	#removeEffect() {
		this.#effect?.destroy();
		this.#effect = undefined;
	}

	cleanUp(): void {
		this.#tween?.remove();
		this.#tween = undefined;
		this.#removeEffect();
	}
}

/**
 * Draw a jagged bolt of lightning from the sky down to `target` that fades
 * away on its own.
 */
function drawLightningBolt(
	scene: Phaser.Scene,
	target: Phaser.Types.Math.Vector2Like,
	color: number
): Phaser.GameObjects.Graphics {
	const startY = scene.cameras.main.worldView.y - 16;
	const targetX = target.x ?? 0;
	const targetY = target.y ?? 0;
	const points: Phaser.Math.Vector2[] = [];
	const segments = Math.max(4, Math.ceil((targetY - startY) / 12));
	for (let i = 0; i <= segments; i++) {
		const progress = i / segments;
		// Wander more in the middle of the bolt than at either end.
		const jitter = i === segments ? 0 : Phaser.Math.Between(-7, 7);
		points.push(
			new Phaser.Math.Vector2(
				targetX + jitter * Math.sin(progress * Math.PI),
				startY + (targetY - startY) * progress
			)
		);
	}
	const bolt = scene.add.graphics();
	bolt.setDepth(config.effectDepth);
	bolt.setBlendMode(Phaser.BlendModes.ADD);
	bolt.lineStyle(5, color, 0.5);
	bolt.strokePoints(points);
	bolt.lineStyle(2, 0xffffff, 1);
	bolt.strokePoints(points);
	bolt.fillStyle(0xffffff, 0.8);
	bolt.fillCircle(targetX, targetY, 6);
	scene.tweens.add({
		targets: bolt,
		alpha: 0,
		duration: 300,
		ease: "Quad.easeIn",
		onComplete: () => bolt.destroy(),
	});
	return bolt;
}

/**
 * Flood the whole area of floor that the player is standing on with
 * lightning. Areas are separated by holes and walls, so the only way to
 * escape is to dash (or otherwise cross) into a different area before it
 * strikes.
 */
type RoomTileBounds = {
	layer: Phaser.Tilemaps.TilemapLayer;
	left: number;
	top: number;
	right: number;
	bottom: number;
};

export class StormStrike implements Behavior {
	name: string;
	#warnTime = 1300;
	#strikeTime = 400;
	#color = 0xfff27a;
	#damage = 1;
	#spareOneArea = false;
	// How close an area must be for it to be picked as the safe one.
	#safeAreaReach = 120;
	#effect: Phaser.GameObjects.Graphics | undefined;
	#tween: Phaser.Tweens.Tween | undefined;
	#bolts: Phaser.GameObjects.Graphics[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];

	constructor(
		name: string,
		config?: {
			// How long the area glows before the lightning comes down.
			warnTime?: number;
			// How long the area stays dangerous once it is struck.
			strikeTime?: number;
			color?: number;
			damage?: number;
			// Strike every area of floor in the room except one near the player
			// that they must escape to.
			spareOneArea?: boolean;
		}
	) {
		this.name = name;
		this.#warnTime = config?.warnTime ?? this.#warnTime;
		this.#strikeTime = config?.strikeTime ?? this.#strikeTime;
		this.#color = config?.color ?? this.#color;
		this.#damage = config?.damage ?? this.#damage;
		this.#spareOneArea = config?.spareOneArea ?? this.#spareOneArea;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const tiles = this.#spareOneArea
			? this.#getAllButOneArea()
			: this.#getPlayerArea();
		if (tiles.length < 1) {
			goToNextState();
			return;
		}
		const effect = sprite.scene.add.graphics();
		// On the ground, under the player and monsters.
		effect.setDepth(config.playerDepth - 1);
		this.#effect = effect;
		this.#tween = sprite.scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: this.#warnTime,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				// Flicker faster as the strike nears.
				const pulse = 0.5 + 0.5 * Math.sin(progress * progress * Math.PI * 14);
				effect.clear();
				effect.fillStyle(this.#color, 0.08 + 0.22 * progress * pulse);
				tiles.forEach((tile) => {
					effect.fillRect(tile.pixelX, tile.pixelY, tile.width, tile.height);
				});
			},
			onComplete: () => {
				this.#strike(sprite, effect, tiles, goToNextState);
			},
		});
	}

	#strike(
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		effect: Phaser.GameObjects.Graphics,
		tiles: Phaser.Tilemaps.Tile[],
		goToNextState: BehaviorCompleteCallback
	): void {
		const scene = sprite.scene;
		scene.sound.play("rock-destroy");
		scene.cameras.main.shake(250, 0.008);
		vibrate(scene, 2, 250);

		// Bolts land all over the area over a short time so it reads as a storm
		// rather than a single strike.
		const boltCount = Phaser.Math.Clamp(Math.ceil(tiles.length / 8), 3, 20);
		Phaser.Utils.Array.Shuffle([...tiles])
			.slice(0, boltCount)
			.forEach((tile, index) => {
				this.#timers.push(
					scene.time.delayedCall(index * 30, () => {
						this.#bolts.push(
							drawLightningBolt(
								scene,
								{ x: tile.getCenterX(), y: tile.getCenterY() },
								this.#color
							)
						);
					})
				);
			});

		const tileKeys = new Set(tiles.map((tile) => `${tile.x},${tile.y}`));
		let hasHitPlayer = false;
		this.#tween = scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: this.#strikeTime,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				effect.clear();
				effect.fillStyle(0xffffff, 0.5 * (1 - progress));
				tiles.forEach((tile) => {
					effect.fillRect(tile.pixelX, tile.pixelY, tile.width, tile.height);
				});
				effect.fillStyle(this.#color, 0.35 * (1 - progress));
				tiles.forEach((tile) => {
					effect.fillRect(tile.pixelX, tile.pixelY, tile.width, tile.height);
				});

				if (hasHitPlayer) {
					return;
				}
				const playerTile = this.#getPlayerTile();
				if (playerTile && tileKeys.has(`${playerTile.x},${playerTile.y}`)) {
					hasHitPlayer = true;
					MainEvents.emit(Events.EnemyHitPlayer, {
						source: sprite,
						damage: this.#damage,
					});
				}
			},
			onComplete: () => {
				this.#tween = undefined;
				this.#removeEffect();
				goToNextState();
			},
		});
	}

	#getPlayerTile(): Phaser.Tilemaps.Tile | null {
		const player = getPlayerOrThrow();
		const feet = getSpriteFeetPosition(player);
		return (
			TilemapLayer.get("Background")?.getTileAtWorldXY(
				feet.x ?? 0,
				feet.y ?? 0
			) ?? null
		);
	}

	#isFloor(tile: Phaser.Tilemaps.Tile | null): boolean {
		if (!tile || !isTileWithPropertiesObject(tile)) {
			return false;
		}
		return !tile.properties.collides && !tile.properties.isHole;
	}

	#getRoomTileBounds(): RoomTileBounds | undefined {
		const layer = TilemapLayer.get("Background");
		const room = getActiveRoom();
		if (!layer || !room) {
			return undefined;
		}
		const left = layer.worldToTileX(room.x ?? 0) ?? 0;
		const top = layer.worldToTileY(room.y ?? 0) ?? 0;
		return {
			layer,
			left,
			top,
			right: left + Math.ceil((room.width ?? 0) / layer.tilemap.tileWidth),
			bottom: top + Math.ceil((room.height ?? 0) / layer.tilemap.tileHeight),
		};
	}

	// All the floor tiles that could be walked to from `start` without leaving
	// the room.
	#getAreaFrom(
		start: Phaser.Tilemaps.Tile,
		bounds: RoomTileBounds
	): Phaser.Tilemaps.Tile[] {
		const { layer, left, top, right, bottom } = bounds;
		const area: Phaser.Tilemaps.Tile[] = [];
		const seen = new Set<string>([`${start.x},${start.y}`]);
		const queue = [start];
		while (queue.length > 0) {
			const tile = queue.shift();
			if (!tile) {
				break;
			}
			area.push(tile);
			[
				[1, 0],
				[-1, 0],
				[0, 1],
				[0, -1],
			].forEach(([dx, dy]) => {
				const x = tile.x + dx;
				const y = tile.y + dy;
				const key = `${x},${y}`;
				if (seen.has(key) || x < left || x >= right || y < top || y >= bottom) {
					return;
				}
				seen.add(key);
				const next = layer.getTileAt(x, y);
				if (next && this.#isFloor(next)) {
					queue.push(next);
				}
			});
		}
		return area;
	}

	// The floor tile the player is on, or the closest one if they are in the
	// middle of crossing a hole.
	#getPlayerFloorTile(
		bounds: RoomTileBounds
	): Phaser.Tilemaps.Tile | undefined {
		const origin = this.#getPlayerTile();
		if (!origin) {
			return undefined;
		}
		if (this.#isFloor(origin)) {
			return origin;
		}
		return bounds.layer
			.getTilesWithin(origin.x - 2, origin.y - 2, 5, 5)
			.filter((tile) => this.#isFloor(tile))
			.sort(
				(a, b) =>
					Phaser.Math.Distance.Between(a.x, a.y, origin.x, origin.y) -
					Phaser.Math.Distance.Between(b.x, b.y, origin.x, origin.y)
			)[0];
	}

	#getPlayerArea(): Phaser.Tilemaps.Tile[] {
		const bounds = this.#getRoomTileBounds();
		if (!bounds) {
			return [];
		}
		const start = this.#getPlayerFloorTile(bounds);
		if (!start) {
			return [];
		}
		return this.#getAreaFrom(start, bounds);
	}

	// Every area except one the player can reach in time: one beside the
	// player's area and close to them.
	#getAllButOneArea(): Phaser.Tilemaps.Tile[] {
		const bounds = this.#getRoomTileBounds();
		if (!bounds) {
			return [];
		}
		const { layer, left, top, right, bottom } = bounds;
		const areas: Phaser.Tilemaps.Tile[][] = [];
		const seen = new Set<Phaser.Tilemaps.Tile>();
		layer
			.getTilesWithin(left, top, right - left, bottom - top)
			.forEach((tile) => {
				if (seen.has(tile) || !this.#isFloor(tile)) {
					return;
				}
				const area = this.#getAreaFrom(tile, bounds);
				area.forEach((areaTile) => seen.add(areaTile));
				areas.push(area);
			});

		const playerTile = this.#getPlayerFloorTile(bounds);
		const playerArea = areas.find(
			(area) => playerTile && area.includes(playerTile)
		);
		// The dash only goes in straight lines so the safe area must be beside
		// the player's area, not diagonal to it.
		const playerRows = new Set(playerArea?.map((tile) => tile.y));
		const playerColumns = new Set(playerArea?.map((tile) => tile.x));
		const feet = getSpriteFeetPosition(getPlayerOrThrow());
		const others = areas
			.filter((area) => area !== playerArea)
			.filter(
				(area) =>
					!playerArea ||
					area.some(
						(tile) => playerRows.has(tile.y) || playerColumns.has(tile.x)
					)
			)
			.map((area) => ({
				area,
				distance: Math.min(
					...area.map((tile) =>
						Phaser.Math.Distance.Between(
							tile.getCenterX(),
							tile.getCenterY(),
							feet.x ?? 0,
							feet.y ?? 0
						)
					)
				),
			}))
			.sort((a, b) => a.distance - b.distance);
		if (others.length < 1) {
			return [];
		}
		const reachable = others.filter(
			({ distance }) => distance <= this.#safeAreaReach
		);
		const safeArea = (
			reachable.length > 0 ? Phaser.Utils.Array.GetRandom(reachable) : others[0]
		).area;
		return areas.filter((area) => area !== safeArea).flat();
	}

	#removeEffect() {
		this.#effect?.destroy();
		this.#effect = undefined;
	}

	cleanUp(): void {
		this.#tween?.remove();
		this.#tween = undefined;
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#bolts.forEach((bolt) => bolt.destroy());
		this.#bolts = [];
		this.#removeEffect();
	}
}

/**
 * Mark the ground where the player is standing and then strike it with
 * lightning.
 */
export class LightningBolt implements Behavior {
	name: string;
	#radius = 18;
	#warnTime = 800;
	#color = 0xfff27a;
	#damage = 1;
	#effect: Phaser.GameObjects.Graphics | undefined;
	#tween: Phaser.Tweens.Tween | undefined;
	#bolt: Phaser.GameObjects.Graphics | undefined;

	constructor(
		name: string,
		config?: {
			radius?: number;
			warnTime?: number;
			color?: number;
			damage?: number;
		}
	) {
		this.name = name;
		this.#radius = config?.radius ?? this.#radius;
		this.#warnTime = config?.warnTime ?? this.#warnTime;
		this.#color = config?.color ?? this.#color;
		this.#damage = config?.damage ?? this.#damage;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const player = getPlayerOrThrow();
		const feet = getSpriteFeetPosition(player);
		const target = { x: feet.x ?? 0, y: feet.y ?? 0 };
		const effect = sprite.scene.add.graphics();
		// On the ground, under the player and monsters.
		effect.setDepth(config.playerDepth - 1);
		this.#effect = effect;
		sprite.scene.sound.play("ice-charge", { volume: 0.4 });
		this.#tween = sprite.scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: this.#warnTime,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				effect.clear();
				effect.fillStyle(this.#color, 0.1 + 0.15 * progress);
				effect.fillCircle(target.x, target.y, this.#radius);
				// The inner circle fills the marker as the strike nears.
				effect.fillStyle(this.#color, 0.35);
				effect.fillCircle(target.x, target.y, this.#radius * progress);
				effect.lineStyle(1, this.#color, 0.6 + 0.4 * progress);
				effect.strokeCircle(target.x, target.y, this.#radius);
			},
			onComplete: () => {
				this.#strike(sprite, effect, target, goToNextState);
			},
		});
	}

	#strike(
		sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody,
		effect: Phaser.GameObjects.Graphics,
		target: { x: number; y: number },
		goToNextState: BehaviorCompleteCallback
	): void {
		const scene = sprite.scene;
		scene.sound.play("rock-destroy", { volume: 0.7 });
		scene.cameras.main.shake(120, 0.004);
		this.#bolt = drawLightningBolt(scene, target, this.#color);

		const hitbox = getPlayerDamageHitboxOrThrow();
		const distance = Phaser.Math.Distance.BetweenPoints(
			target,
			hitbox.body.center
		);
		const hitboxSize = Math.max(hitbox.body.halfWidth, hitbox.body.halfHeight);
		if (distance <= this.#radius + hitboxSize) {
			MainEvents.emit(Events.EnemyHitPlayer, {
				source: sprite,
				damage: this.#damage,
			});
		}

		this.#tween = scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: 250,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				effect.clear();
				effect.fillStyle(0xffffff, 0.6 * (1 - progress));
				effect.fillCircle(target.x, target.y, this.#radius);
				effect.lineStyle(2, this.#color, 1 - progress);
				effect.strokeCircle(
					target.x,
					target.y,
					this.#radius * (1 + 0.3 * progress)
				);
			},
			onComplete: () => {
				this.#tween = undefined;
				this.#removeEffect();
				goToNextState();
			},
		});
	}

	#removeEffect() {
		this.#effect?.destroy();
		this.#effect = undefined;
	}

	cleanUp(): void {
		this.#tween?.remove();
		this.#tween = undefined;
		this.#bolt?.destroy();
		this.#bolt = undefined;
		this.#removeEffect();
	}
}

/**
 * Fly up out of sight, chase the player with a shadow, then lock on and slam
 * down where the shadow is.
 */
export class DiveBomb implements Behavior {
	name: string;
	#riseHeight = 160;
	#riseTime = 400;
	#trackTime = 1400;
	#trackSpeed = 130;
	#lockTime = 500;
	#fallTime = 180;
	#radius = 28;
	#damage = 1;
	#color = 0xffffff;
	#postAttackTime = 0;

	#sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody | undefined;
	#shadow: Phaser.GameObjects.Graphics | undefined;
	#shadowPosition = { x: 0, y: 0 };
	#isTracking = false;
	#tweens: Phaser.Tweens.Tween[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];
	#saved: { harmless: boolean; hittable: boolean; alpha: number } | undefined;

	constructor(
		name: string,
		config?: {
			// How long the shadow follows the player.
			trackTime?: number;
			// How fast the shadow follows the player in pixels per second.
			trackSpeed?: number;
			// How long the shadow stays still and flashes before the boss lands.
			lockTime?: number;
			// How far from the landing spot the player is hit.
			radius?: number;
			damage?: number;
			// The color the shadow flashes when it locks on.
			color?: number;
			postAttackTime?: number;
		}
	) {
		this.name = name;
		this.#trackTime = config?.trackTime ?? this.#trackTime;
		this.#trackSpeed = config?.trackSpeed ?? this.#trackSpeed;
		this.#lockTime = config?.lockTime ?? this.#lockTime;
		this.#radius = config?.radius ?? this.#radius;
		this.#damage = config?.damage ?? this.#damage;
		this.#color = config?.color ?? this.#color;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		this.#sprite = sprite;
		const scene = sprite.scene;
		sprite.body.stop();
		this.#saved = {
			harmless: sprite.data.get(DataKeys.IsHarmless),
			hittable: sprite.data.get(DataKeys.Hittable),
			alpha: sprite.alpha,
		};
		sprite.data.set(DataKeys.IsHarmless, true);
		sprite.data.set(DataKeys.Hittable, false);
		// The body stays behind while the boss is in the air so that it doesn't
		// bump into walls; it's put back where the boss lands.
		sprite.body.enable = false;

		// The distance from the body's center to the sprite's position, so we
		// can put the body exactly where the shadow is when it lands.
		const offset = {
			x: sprite.x - sprite.body.center.x,
			y: sprite.y - sprite.body.center.y,
		};
		this.#shadowPosition = {
			x: sprite.body.center.x,
			y: sprite.body.bottom - 4,
		};
		this.#shadow = scene.add.graphics();
		this.#shadow.setDepth(config.playerDepth - 1);
		this.#drawShadow(0.3, 0x000000);

		scene.sound.play("wind", { volume: 0.6 });
		this.#tweens.push(
			scene.tweens.add({
				targets: sprite,
				y: sprite.y - this.#riseHeight,
				alpha: 0,
				duration: this.#riseTime,
				ease: "Quad.easeIn",
				onComplete: () => {
					this.#isTracking = true;
					this.#timers.push(
						scene.time.delayedCall(this.#trackTime, () => {
							this.#isTracking = false;
							this.#lockOn(offset, goToNextState);
						})
					);
				},
			})
		);
	}

	update(sprite: Phaser.GameObjects.Sprite): void {
		if (!this.#isTracking) {
			return;
		}
		const player = getPlayerOrThrow();
		const feet = getSpriteFeetPosition(player);
		const target = new Phaser.Math.Vector2(feet.x ?? 0, (feet.y ?? 0) + 4);
		const position = new Phaser.Math.Vector2(this.#shadowPosition);
		const step = (this.#trackSpeed * sprite.scene.game.loop.delta) / 1000;
		if (position.distance(target) <= step) {
			position.copy(target);
		} else {
			position.add(target.subtract(position).normalize().scale(step));
		}
		this.#shadowPosition = { x: position.x, y: position.y };
		this.#drawShadow(0.5, 0x000000);
	}

	#lockOn(
		offset: { x: number; y: number },
		goToNextState: BehaviorCompleteCallback
	): void {
		const sprite = this.#sprite;
		if (!sprite) {
			return;
		}
		const scene = sprite.scene;
		scene.sound.play("ice-charge", { volume: 0.5 });
		this.#tweens.push(
			scene.tweens.addCounter({
				from: 0,
				to: 1,
				duration: this.#lockTime,
				onUpdate: (tween) => {
					const progress = tween.getValue() ?? 0;
					const flash = Math.sin(progress * Math.PI * 8) > 0;
					this.#drawShadow(0.5 + 0.3 * progress, 0x000000, flash);
				},
				onComplete: () => {
					this.#fall(offset, goToNextState);
				},
			})
		);
	}

	#fall(
		offset: { x: number; y: number },
		goToNextState: BehaviorCompleteCallback
	): void {
		const sprite = this.#sprite;
		if (!sprite) {
			return;
		}
		const scene = sprite.scene;
		const landing = { ...this.#shadowPosition };
		// The shadow is at the boss's feet but we line up its body's center.
		const bodyCenterY = landing.y - sprite.body.halfHeight + 4;
		sprite.setPosition(
			landing.x + offset.x,
			bodyCenterY + offset.y - this.#riseHeight
		);
		sprite.setAlpha(this.#saved?.alpha ?? 1);
		this.#tweens.push(
			scene.tweens.add({
				targets: sprite,
				y: bodyCenterY + offset.y,
				duration: this.#fallTime,
				ease: "Quad.easeIn",
				onComplete: () => {
					this.#land(landing, goToNextState);
				},
			})
		);
	}

	#land(
		landing: { x: number; y: number },
		goToNextState: BehaviorCompleteCallback
	): void {
		const sprite = this.#sprite;
		if (!sprite) {
			return;
		}
		const scene = sprite.scene;
		this.#restore();
		scene.sound.play("rock-destroy", { volume: 0.8 });
		scene.cameras.main.shake(300, 0.012);
		vibrate(scene, 2, 300);

		const hitbox = getPlayerDamageHitboxOrThrow();
		const distance = Phaser.Math.Distance.BetweenPoints(
			landing,
			hitbox.body.center
		);
		const hitboxSize = Math.max(hitbox.body.halfWidth, hitbox.body.halfHeight);
		if (distance <= this.#radius + hitboxSize) {
			MainEvents.emit(Events.EnemyHitPlayer, {
				source: sprite,
				damage: this.#damage,
			});
		}

		// A ring of dust shows how far the impact reached. It isn't removed in
		// cleanUp because the attack can finish before the ring does (eg: if
		// hitting the player pauses tweens) so it removes itself.
		const ring = scene.add.graphics();
		ring.setDepth(config.playerDepth - 1);
		scene.tweens.addCounter({
			from: 0,
			to: 1,
			duration: 300,
			onUpdate: (tween) => {
				const progress = tween.getValue() ?? 0;
				ring.clear();
				ring.lineStyle(3, 0xffffff, 0.8 * (1 - progress));
				ring.strokeEllipse(
					landing.x,
					landing.y,
					this.#radius * 2 * (0.5 + progress),
					this.#radius * (0.5 + progress)
				);
			},
			onComplete: () => ring.destroy(),
			onStop: () => ring.destroy(),
		});

		this.#timers.push(
			scene.time.delayedCall(this.#postAttackTime, () => goToNextState())
		);
	}

	#drawShadow(alpha: number, color: number, flash = false): void {
		const shadow = this.#shadow;
		if (!shadow) {
			return;
		}
		const { x, y } = this.#shadowPosition;
		shadow.clear();
		shadow.fillStyle(color, alpha);
		shadow.fillEllipse(x, y, 36, 14);
		if (flash) {
			shadow.lineStyle(2, this.#color, 1);
			shadow.strokeEllipse(x, y, this.#radius * 2, this.#radius);
		}
	}

	// Put the boss back to normal: on the ground, solid, and dangerous.
	#restore(): void {
		const sprite = this.#sprite;
		this.#shadow?.destroy();
		this.#shadow = undefined;
		if (!sprite?.body || !this.#saved) {
			return;
		}
		sprite.setAlpha(this.#saved.alpha);
		sprite.data.set(DataKeys.IsHarmless, this.#saved.harmless);
		sprite.data.set(DataKeys.Hittable, this.#saved.hittable);
		sprite.body.enable = true;
		sprite.body.reset(sprite.x, sprite.y);
		this.#saved = undefined;
	}

	cleanUp(): void {
		this.#isTracking = false;
		this.#tweens.forEach((tween) => tween.remove());
		this.#tweens = [];
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#restore();
	}
}

export class LaserSight implements Behavior {
	#speed = 50;
	#postAttackTime = 1000;
	#maxLength = 500;
	#minLength = 1;
	#color = 0xff0000;
	#isHidden = true;
	#fromCenter = false;
	#angleOffset = 0;
	#onTarget: undefined | ((target: { x: number; y: number }) => void);
	#effect: Phaser.GameObjects.Graphics | undefined;
	#effectTween: Phaser.Tweens.Tween | undefined;
	#timer: Phaser.Time.TimerEvent | undefined;
	name: string;

	// How long the line takes to shoot out from the monster.
	static #extendTime = 150;
	// The line flashes solid this long before the attack to show it's coming.
	static #lockOnTime = 150;
	static #dashLength = 6;
	static #dashGap = 4;
	// How fast the dashes march toward the target, in pixels per second.
	static #dashSpeed = 60;

	constructor(
		name: string,
		options?: {
			speed?: number;
			postAttackTime?: number;
			color?: number;
			isHidden?: boolean;
			maxLength?: number;
			// Extend the line past the player to at least this length.
			minLength?: number;
			// Aim from the center of the sprite to the center of the player rather
			// than from corner to corner. Better for large sprites.
			fromCenter?: boolean;
			// Aim this many degrees away from the player (eg: for a spread).
			angleOffset?: number;
			onTarget: undefined | ((target: { x: number; y: number }) => void);
		}
	) {
		this.name = name;
		this.#speed = options?.speed ?? this.#speed;
		this.#postAttackTime = options?.postAttackTime ?? this.#postAttackTime;
		this.#color = options?.color ?? this.#color;
		this.#isHidden = options?.isHidden ?? this.#isHidden;
		this.#maxLength = options?.maxLength ?? this.#maxLength;
		this.#minLength = options?.minLength ?? this.#minLength;
		this.#fromCenter = options?.fromCenter ?? this.#fromCenter;
		this.#angleOffset = options?.angleOffset ?? this.#angleOffset;
		this.#onTarget = options?.onTarget;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		if (!player.body) {
			throw new Error("Could not update monster");
		}
		const start = this.#fromCenter
			? { x: sprite.body.center.x, y: sprite.body.center.y }
			: { x: sprite.body.x, y: sprite.body.y };
		const playerTarget = this.#fromCenter
			? { x: player.body.center.x, y: player.body.center.y }
			: { x: player.body.x, y: player.body.y };
		const originalTarget = Phaser.Math.RotateAround(
			{ ...playerTarget },
			start.x,
			start.y,
			Phaser.Math.DegToRad(this.#angleOffset)
		);
		const target = getLimitedEndPoint({
			startX: start.x,
			startY: start.y,
			endX: originalTarget.x,
			endY: originalTarget.y,
			maxLength: this.#maxLength,
			minLength: this.#minLength,
		});
		if (!this.#isHidden) {
			const effect = sprite.scene.add.graphics();
			this.#effect = effect;
			this.#effectTween = sprite.scene.tweens.addCounter({
				from: 0,
				to: this.#postAttackTime,
				duration: this.#postAttackTime,
				onUpdate: (tween) =>
					this.#drawSight(effect, start, target, tween.getValue() ?? 0),
			});
		}
		this.#timer = sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				this.#timer = undefined;
				this.#removeEffect();
				goToNextState();
			},
		});
		this.#onTarget?.(target);
	}

	/**
	 * Draw the sight at `elapsed` ms: a dashed core marching toward the target
	 * over a soft glow, shooting out from the monster, brightening as the attack
	 * nears, and flashing solid just before it happens.
	 */
	#drawSight(
		effect: Phaser.GameObjects.Graphics,
		start: { x: number; y: number },
		target: { x: number; y: number },
		elapsed: number
	) {
		effect.clear();
		const length = Phaser.Math.Distance.Between(
			start.x,
			start.y,
			target.x,
			target.y
		);
		if (length === 0) {
			return;
		}
		const dirX = (target.x - start.x) / length;
		const dirY = (target.y - start.y) / length;
		const pointAt = (distance: number) => ({
			x: start.x + dirX * distance,
			y: start.y + dirY * distance,
		});

		const extendTime = Math.min(
			LaserSight.#extendTime,
			this.#postAttackTime / 4
		);
		const reach =
			length * Phaser.Math.Easing.Cubic.Out(Math.min(1, elapsed / extendTime));
		const end = pointAt(reach);
		const progress = elapsed / this.#postAttackTime;
		const isLockedOn = this.#postAttackTime - elapsed <= LaserSight.#lockOnTime;

		// Shift the core from the monster's color toward white as the attack
		// nears.
		const base = Phaser.Display.Color.IntegerToColor(this.#color);
		const white = Phaser.Display.Color.IntegerToColor(0xffffff);
		const tinted = Phaser.Display.Color.Interpolate.ColorWithColor(
			base,
			white,
			100,
			isLockedOn ? 70 : progress * 40
		);
		const coreColor = Phaser.Display.Color.GetColor(
			tinted.r,
			tinted.g,
			tinted.b
		);

		effect.lineStyle(5, this.#color, isLockedOn ? 0.5 : 0.15 + progress * 0.2);
		effect.lineBetween(start.x, start.y, end.x, end.y);

		if (isLockedOn) {
			effect.lineStyle(2, coreColor, 1);
			effect.lineBetween(start.x, start.y, end.x, end.y);
			return;
		}

		effect.lineStyle(1, coreColor, 0.6 + progress * 0.4);
		const period = LaserSight.#dashLength + LaserSight.#dashGap;
		const offset = ((elapsed / 1000) * LaserSight.#dashSpeed) % period;
		for (
			let dashStart = offset - period;
			dashStart < reach;
			dashStart += period
		) {
			const from = pointAt(Math.max(0, dashStart));
			const to = pointAt(Math.min(reach, dashStart + LaserSight.#dashLength));
			if (dashStart + LaserSight.#dashLength > 0) {
				effect.lineBetween(from.x, from.y, to.x, to.y);
			}
		}
	}

	#removeEffect() {
		this.#effectTween?.remove();
		this.#effectTween = undefined;
		this.#effect?.destroy();
		this.#effect = undefined;
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
		this.#removeEffect();
	}
}

export class BlackOrbAttack implements Behavior {
	#speed = 50;
	#postAttackTime = 1000;
	#maxLifetime = 6000;
	name: string;

	constructor(name: string, speed: number, postAttackTime: number) {
		this.name = name;
		this.#speed = speed;
		this.#postAttackTime = postAttackTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const circleData:
			| { effects?: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody[] }
			| undefined = sprite.data.get("SummonCircle");
		if (!Array.isArray(circleData?.effects)) {
			goToNextState();
			return;
		}
		if (circleData.effects.length === 0) {
			goToNextState();
			return;
		}
		const enemy = circleData.effects.pop();
		if (!enemy) {
			throw new Error("Could not update monster");
		}
		sprite.data.set("SummonCircle", circleData);
		if (!enemy.active) {
			goToNextState();
			return;
		}

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.moveToObject(enemy, playerDamageHitbox, this.#speed);

		sprite.scene.physics.add.overlap(playerDamageHitbox, enemy, () => {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			enemy.emit(Events.MonsterKillRequest);
		});
		MainEvents.once(Events.LeavingRoom, () => {
			enemy?.emit(Events.MonsterKillRequest);
		});

		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				goToNextState();
			},
		});

		sprite.scene.time.addEvent({
			delay: this.#maxLifetime,
			callback: () => {
				enemy?.emit(Events.MonsterKillRequest);
			},
		});
	}
}

/**
 * True if the tile is in the outermost row or column of tiles in the room.
 */
function isTileOnRoomEdge(
	tile: Phaser.Tilemaps.Tile,
	room: Phaser.Types.Tilemaps.TiledObject
): boolean {
	if (
		room.x === undefined ||
		room.y === undefined ||
		room.width === undefined ||
		room.height === undefined
	) {
		return true;
	}
	return (
		tile.getLeft() < room.x + tile.width ||
		tile.getRight() > room.x + room.width - tile.width ||
		tile.getTop() < room.y + tile.height ||
		tile.getBottom() > room.y + room.height - tile.height
	);
}

export class RangedRockBall implements Behavior {
	#speed = 160;
	#postAttackTime = 2200;
	#maxLifetime = 10000;
	#hitsWalls = true;
	#ignoreInteriorWalls = false;
	#forceDirectionDegree: number | undefined = undefined;
	#colorTint: number | undefined;
	#appearance: "rock" | "ice" = "rock";
	name: string;

	constructor(
		name: string,
		config?: {
			speed?: number;
			postAttackTime?: number;
			hitsWalls?: boolean;
			/**
			 * Only break on walls at the edge of the room, passing over any inside
			 * it (eg: a ledge) so the player can't hide behind them.
			 */
			ignoreInteriorWalls?: boolean;
			forceDirectionDegree?: number;
			colorTint?: number;
			// "ice" is a glowing ice shard that bursts instead of a rock.
			appearance?: "rock" | "ice";
		}
	) {
		this.name = name;
		this.#speed = config?.speed ?? this.#speed;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
		this.#hitsWalls = config?.hitsWalls ?? this.#hitsWalls;
		this.#ignoreInteriorWalls =
			config?.ignoreInteriorWalls ?? this.#ignoreInteriorWalls;
		this.#forceDirectionDegree = config?.forceDirectionDegree;
		this.#colorTint = config?.colorTint;
		this.#appearance = config?.appearance ?? this.#appearance;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		const isIce = this.#appearance === "ice";
		const effect = isIce
			? sprite.scene.add.sprite(
					sprite.body.center.x,
					sprite.body.center.y,
					"ice_ball",
					3
				)
			: sprite.scene.add.sprite(
					sprite.body.center.x,
					sprite.body.center.y,
					"dungeon_tiles_sprites",
					865
				);
		sprite.scene.physics.add.existing(effect);
		effect.setDepth(config.effectDepth);
		if (!isDynamicSprite(effect)) {
			throw new Error("Could not update rock ball");
		}
		if (isIce) {
			createIceShardAnimations(sprite.scene);
			// The ice frames are twice the size of the rock tile, so halve them to
			// end up with about the same size sprite and hitbox.
			effect.setScale(0.5);
			effect.body.setSize(13, 13);
			effect.anims.play("ice-shard", true);
		} else {
			effect.setDisplaySize(effect.body.width * 0.8, effect.body.height * 0.8);
			effect.body.setSize(effect.body.width * 0.5, effect.body.height * 0.5);
		}
		if (this.#colorTint) {
			effect.setTint(this.#colorTint);
		}

		if (undefined === this.#forceDirectionDegree) {
			const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
			sprite.scene.physics.moveToObject(
				effect,
				playerDamageHitbox,
				this.#speed
			);
		}
		if (undefined !== this.#forceDirectionDegree) {
			const velocity = sprite.scene.physics.velocityFromAngle(
				this.#forceDirectionDegree,
				1
			);
			effect.body.setVelocity(
				velocity.x * this.#speed,
				velocity.y * this.#speed
			);
		}

		let isDestroyed = false;
		const onDestroy = () => {
			if (!effect?.anims || isDestroyed) {
				return;
			}
			isDestroyed = true;
			sprite.scene?.sound.play(isIce ? "freeze" : "rock-destroy", {
				loop: false,
				volume: isIce ? 0.3 : 0.5,
			});
			effect.body.stop();
			if (isIce) {
				effect.anims?.play("ice-shard-break", true);
			} else {
				effect.setOrigin(0.6, 0.5);
				effect.anims?.play("explode", true);
			}
			sprite.scene?.cameras.main.shake(200, 0.004);
			vibrate(sprite.scene, 1, 200);
			effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
				effect?.destroy();
			});
		};

		if (this.#hitsWalls) {
			const landLayer = getMap().getLayer("Background");
			if (!landLayer) {
				throw new Error("Could not find bg layer for RangedRockBall");
			}
			const stuffLayer = getMap().getLayer("Stuff");
			if (!stuffLayer) {
				throw new Error("Could not find stuff layer for RangedRockBall");
			}
			const room = this.#ignoreInteriorWalls ? getActiveRoom() : undefined;
			const shouldHitTile = (_: unknown, tile: unknown) =>
				!room ||
				!(tile instanceof Phaser.Tilemaps.Tile) ||
				isTileOnRoomEdge(tile, room);
			sprite.scene.physics.add.collider(
				effect,
				stuffLayer.tilemapLayer,
				() => {
					onDestroy();
				},
				shouldHitTile
			);
			sprite.scene.physics.add.collider(
				effect,
				landLayer.tilemapLayer,
				() => {
					onDestroy();
				},
				shouldHitTile
			);
		}

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			onDestroy();
		});

		sprite.once(Events.MonsterDying, () => {
			onDestroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			onDestroy();
		});

		sprite.scene.time.addEvent({
			delay: this.#maxLifetime,
			callback: () => {
				onDestroy();
			},
		});
		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				goToNextState();
			},
		});
	}
}

function createIceShardAnimations(scene: Phaser.Scene) {
	if (!scene.anims.exists("ice-shard")) {
		scene.anims.create({
			key: "ice-shard",
			// The solid ball frames, pulsing.
			frames: scene.anims.generateFrameNumbers("ice_ball", {
				frames: [2, 3, 4, 3],
			}),
			frameRate: 12,
			repeat: -1,
		});
	}
	if (!scene.anims.exists("ice-shard-break")) {
		scene.anims.create({
			key: "ice-shard-break",
			// The ring frames, breaking apart.
			frames: scene.anims.generateFrameNumbers("ice_ball", {
				start: 6,
				end: 11,
			}),
			frameRate: 24,
		});
	}
}

export class FireBallRing implements Behavior {
	#speed = 50;
	#postAttackTime = 1000;
	#hitsWalls = false;
	#colorTint: number | undefined;
	#count: number = 1;
	#angleOffset: number = 0;
	#fireballs: Behavior[] = [];
	name: string;

	constructor(
		name: string,
		config?: {
			speed?: number;
			postAttackTime?: number;
			hitsWalls?: boolean;
			colorTint?: number;
			count?: number;
			// Rotate the ring (in degrees) so consecutive rings leave different
			// gaps.
			angleOffset?: number;
		}
	) {
		this.name = name;
		this.#speed = config?.speed ?? this.#speed;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
		this.#hitsWalls = config?.hitsWalls ?? this.#hitsWalls;
		this.#colorTint = config?.colorTint;
		this.#count = config?.count ?? this.#count;
		this.#angleOffset = config?.angleOffset ?? this.#angleOffset;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	) {
		for (let i = 0; i < this.#count; i++) {
			this.#shootFire(i, sprite, enemyManager);
		}
		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				goToNextState();
			},
		});
	}

	#shootFire(
		fireballNumber: number,
		sprite: Phaser.GameObjects.Sprite,
		enemyManager: EnemyManager
	) {
		const fireball: Behavior = new RangedFireBall(
			"fireball-" + fireballNumber,
			{
				speed: this.#speed,
				postAttackTime: 0,
				hitsWalls: this.#hitsWalls,
				forceDirectionDegree:
					(360 / this.#count) * fireballNumber + this.#angleOffset,
				colorTint: this.#colorTint,
			}
		);
		fireball.init(sprite, () => ({}), enemyManager);
		this.#fireballs.push(fireball);
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		_goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	) {
		this.#fireballs.forEach((fireball) => {
			fireball.update?.(sprite, () => ({}), enemyManager);
		});
	}
}

/**
 * Release a ring of spirit orbs that drift outward while curving around the
 * spot they came from, so the gaps between them sweep around rather than
 * staying put.
 */
export class SpiritOrbRing implements Behavior {
	name: string;
	#speed = 70;
	#count = 12;
	#angleOffset = 0;
	#spin = 40;
	#colorTint: number | undefined;
	#postAttackTime = 800;
	#timer: Phaser.Time.TimerEvent | undefined;

	constructor(
		name: string,
		config?: {
			// How fast the orbs move away from the center (pixels per second).
			speed?: number;
			count?: number;
			// Rotate the ring (in degrees) so consecutive rings leave different
			// gaps.
			angleOffset?: number;
			// How fast the ring turns (degrees per second); negative is
			// counterclockwise.
			spin?: number;
			colorTint?: number;
			postAttackTime?: number;
		}
	) {
		this.name = name;
		this.#speed = config?.speed ?? this.#speed;
		this.#count = config?.count ?? this.#count;
		this.#angleOffset = config?.angleOffset ?? this.#angleOffset;
		this.#spin = config?.spin ?? this.#spin;
		this.#colorTint = config?.colorTint;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		if (!sprite.scene.anims.exists("spirit-orb")) {
			sprite.scene.anims.create({
				key: "spirit-orb",
				frames: sprite.anims.generateFrameNumbers("spirit-power"),
				frameRate: 16,
				repeat: -1,
			});
		}
		const center = { x: sprite.body.center.x, y: sprite.body.center.y };
		for (let i = 0; i < this.#count; i++) {
			new SpiritOrb(sprite, center, {
				angle: (360 / this.#count) * i + this.#angleOffset,
				speed: this.#speed,
				spin: this.#spin,
				colorTint: this.#colorTint,
			});
		}
		sprite.scene.sound.play("holy", { volume: 0.5 });
		this.#timer = sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				this.#timer = undefined;
				goToNextState();
			},
		});
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
	}
}

class SpiritOrb extends Phaser.Physics.Arcade.Sprite {
	#source: Phaser.GameObjects.Sprite;
	#center: { x: number; y: number };
	#angle: number;
	#radius = 0;
	#speed: number;
	#spin: number;
	#overlap: Phaser.Physics.Arcade.Collider | undefined;

	constructor(
		source: Phaser.GameObjects.Sprite,
		center: { x: number; y: number },
		options: {
			angle: number;
			speed: number;
			spin: number;
			colorTint?: number;
		}
	) {
		super(source.scene, center.x, center.y, "spirit-power", 0);
		this.#source = source;
		this.#center = center;
		this.#angle = options.angle;
		this.#speed = options.speed;
		this.#spin = options.spin;
		this.scene.add.existing(this);
		this.scene.physics.add.existing(this);
		this.setDepth(config.effectDepth);
		this.setDisplaySize(18, 18);
		this.setBlendMode(Phaser.BlendModes.ADD);
		if (options.colorTint !== undefined) {
			this.setTint(options.colorTint);
		}
		this.anims.play("spirit-orb", true);
		// Start each orb at a different point in the animation so the ring
		// shimmers rather than pulsing all at once.
		this.anims.setProgress(Math.random());
		if (this.body instanceof Phaser.Physics.Arcade.Body) {
			// In unscaled frame pixels (32x32): a circle of about 5 pixels once
			// shrunk to display size, in the middle of the frame.
			this.body.setCircle(9, 7, 7);
		}

		this.#overlap = this.scene.physics.add.overlap(
			getPlayerDamageHitboxOrThrow(),
			this,
			() => {
				MainEvents.emit(Events.EnemyHitPlayer, {
					source: this.#source,
					damage: 1,
				});
				this.destroy();
			}
		);
		source.once(Events.MonsterDying, this.#remove, this);
		MainEvents.once(Events.LeavingRoom, this.#remove, this);
	}

	#remove(): void {
		this.destroy();
	}

	preUpdate(time: number, delta: number): void {
		super.preUpdate(time, delta);
		if (!(this.body instanceof Phaser.Physics.Arcade.Body) || delta <= 0) {
			return;
		}
		const room = getActiveRoom();
		if (
			!room?.x ||
			!room.y ||
			!room.width ||
			!room.height ||
			!new Phaser.Geom.Rectangle(
				room.x,
				room.y,
				room.width,
				room.height
			).contains(this.x, this.y)
		) {
			this.destroy();
			return;
		}
		// Move outward and around the center: the radial part of the velocity
		// pushes the orb away and the tangential part (which grows as the ring
		// does) turns it.
		this.#radius += (this.#speed * delta) / 1000;
		this.#angle += (this.#spin * delta) / 1000;
		const angle = Phaser.Math.DegToRad(this.#angle);
		const target = {
			x: this.#center.x + Math.cos(angle) * this.#radius,
			y: this.#center.y + Math.sin(angle) * this.#radius,
		};
		// Steer toward where the orb should be next frame rather than setting
		// its position so the physics body stays in step.
		this.body.setVelocity(
			((target.x - this.x) * 1000) / delta,
			((target.y - this.y) * 1000) / delta
		);
	}

	destroy(fromScene?: boolean): void {
		this.#overlap?.destroy();
		this.#overlap = undefined;
		this.#source?.off(Events.MonsterDying, this.#remove, this);
		MainEvents.off(Events.LeavingRoom, this.#remove, this);
		super.destroy(fromScene);
	}
}

/**
 * Fire rocks outward in all directions at once, eg: as a shockwave.
 *
 * Use `angleOffset` to rotate the ring so that consecutive rings leave
 * different gaps.
 */
export class RockBallRing implements Behavior {
	#speed = 80;
	#postAttackTime = 600;
	#count: number = 8;
	#angleOffset: number = 0;
	#ignoreInteriorWalls = false;
	#colorTint: number | undefined;
	#appearance: "rock" | "ice" = "rock";
	#timer: Phaser.Time.TimerEvent | undefined;
	name: string;

	constructor(
		name: string,
		config?: {
			speed?: number;
			postAttackTime?: number;
			count?: number;
			angleOffset?: number;
			// See `RangedRockBall`.
			ignoreInteriorWalls?: boolean;
			colorTint?: number;
			// See `RangedRockBall`.
			appearance?: "rock" | "ice";
		}
	) {
		this.name = name;
		this.#ignoreInteriorWalls =
			config?.ignoreInteriorWalls ?? this.#ignoreInteriorWalls;
		this.#speed = config?.speed ?? this.#speed;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
		this.#count = config?.count ?? this.#count;
		this.#angleOffset = config?.angleOffset ?? this.#angleOffset;
		this.#colorTint = config?.colorTint;
		this.#appearance = config?.appearance ?? this.#appearance;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	) {
		for (let i = 0; i < this.#count; i++) {
			new RangedRockBall(this.name, {
				speed: this.#speed,
				postAttackTime: 0,
				forceDirectionDegree: this.#angleOffset + (360 / this.#count) * i,
				ignoreInteriorWalls: this.#ignoreInteriorWalls,
				colorTint: this.#colorTint,
				appearance: this.#appearance,
			}).init(sprite, () => {});
		}
		this.#timer = sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				this.#timer = undefined;
				goToNextState();
			},
		});
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
	}
}

export class FireWall implements Behavior {
	#speed = 5000;
	#fireHeight = 16;
	#direction: "left" | "right" = "right";
	#postAttackTime = 1000;
	#hitsWalls = false;
	#colorTint: number | undefined;
	#count: number | undefined;
	#telegraphTime = 0;
	#getGapRows: (() => number[]) | undefined;
	#gapRows: number[] = [];
	#markers: Phaser.GameObjects.Sprite[] = [];
	#markerTweens: Phaser.Tweens.Tween[] = [];
	#timers: Phaser.Time.TimerEvent[] = [];
	name: string;

	constructor(
		name: string,
		config?: {
			speed?: number;
			direction?: "left" | "right";
			postAttackTime?: number;
			hitsWalls?: boolean;
			colorTint?: number;
			count?: number;
			fireHeight?: number;
			// Show a marker where each wave will start for this long before
			// launching, so the player can see the side and the gaps.
			telegraphTime?: number;
			// Rows (counting from the top of the room) to leave out of the wall so
			// the player can dodge through them. Called each time the wall is
			// made so it can be different every time.
			gapRows?: () => number[];
		}
	) {
		this.name = name;
		this.#speed = config?.speed ?? this.#speed;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
		this.#hitsWalls = config?.hitsWalls ?? this.#hitsWalls;
		this.#direction = config?.direction ?? this.#direction;
		this.#colorTint = config?.colorTint;
		this.#count = config?.count;
		this.#fireHeight = config?.fireHeight ?? this.#fireHeight;
		this.#telegraphTime = config?.telegraphTime ?? this.#telegraphTime;
		this.#getGapRows = config?.gapRows;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		sprite.scene.anims.create({
			key: "fire-power",
			frames: sprite.anims.generateFrameNumbers("fire-power"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		const activeRoom = getActiveRoom();
		if (!activeRoom?.width || !activeRoom.height) {
			throw new Error("Cannot work outside of room");
		}
		const count = this.#count ?? activeRoom.height / this.#fireHeight;
		this.#gapRows = this.#getGapRows?.() ?? [];
		const launch = () => {
			// Launch from the markers (if any) so the waves appear where the player
			// was told to expect them.
			const startX =
				this.#markers.length > 0 ? this.#getMarkerX(sprite) : undefined;
			this.#removeMarkers();
			for (let i = 0; i < count; i++) {
				if (!this.#gapRows.includes(i)) {
					this.#shootFire(sprite, i, startX);
				}
			}
			this.#timers.push(
				sprite.scene.time.addEvent({
					delay: this.#postAttackTime,
					callback: () => {
						goToNextState();
					},
				})
			);
		};
		if (this.#telegraphTime <= 0) {
			launch();
			return;
		}
		for (let i = 0; i < count; i++) {
			if (!this.#gapRows.includes(i)) {
				this.#showMarker(sprite, i);
			}
		}
		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: this.#telegraphTime,
				callback: launch,
			})
		);
	}

	cleanUp(): void {
		this.#timers.forEach((timer) => timer.remove());
		this.#timers = [];
		this.#removeMarkers();
	}

	#getStartPosition(count: number): { x: number; y: number } {
		const activeRoom = getActiveRoom();
		if (
			!activeRoom?.x ||
			!activeRoom.y ||
			!activeRoom.width ||
			!activeRoom.height
		) {
			throw new Error("Cannot work outside of room");
		}
		return {
			x:
				this.#direction === "right"
					? activeRoom.x
					: activeRoom.x + activeRoom.width,
			y: activeRoom.y + count * this.#fireHeight,
		};
	}

	/**
	 * A bright copy of the wave that swells up on the side it will come from,
	 * pulses, and flashes white right before launch.
	 *
	 * Rooms can be wider than the screen, so the marker sits at the edge of
	 * the camera's view (but never outside the room) rather than at the wall,
	 * which might be off-screen.
	 */
	#showMarker(sprite: Phaser.GameObjects.Sprite, count: number): void {
		const markerScale = 0.8;
		const flashTime = 150;
		const position = this.#getStartPosition(count);
		const marker = sprite.scene.add.sprite(
			this.#getMarkerX(sprite),
			position.y,
			"fire-power",
			0
		);
		if (!sprite.scene.anims.exists("fire-power-marker")) {
			sprite.scene.anims.create({
				key: "fire-power-marker",
				// Only the swirling frames; the rest shrink away.
				frames: sprite.anims.generateFrameNumbers("fire-power", {
					start: 0,
					end: 5,
				}),
				frameRate: 12,
				repeat: -1,
			});
		}
		marker.setDepth(config.effectDepth);
		marker.setScale(0);
		// A solid, lightened version of the wave color stands out against water.
		const markerColor = Phaser.Display.Color.Interpolate.ColorWithColor(
			Phaser.Display.Color.IntegerToColor(this.#colorTint ?? 0xffffff),
			Phaser.Display.Color.IntegerToColor(0xffffff),
			100,
			50
		);
		const lightColor = Phaser.Display.Color.GetColor(
			markerColor.r,
			markerColor.g,
			markerColor.b
		);
		marker.setTintFill(lightColor);
		marker.anims.play("fire-power-marker", true);
		this.#markers.push(marker);

		// Stagger the rows so the edge ripples like water.
		const stagger = count * 30;
		const growTime = Math.max(0, this.#telegraphTime * 0.4 - stagger);
		this.#markerTweens.push(
			sprite.scene.tweens.add({
				targets: marker,
				scale: markerScale,
				duration: growTime,
				delay: stagger,
				ease: "Back.easeOut",
			}),
			sprite.scene.tweens.add({
				targets: marker,
				alpha: 0.6,
				y: position.y - 3,
				duration: 200,
				yoyo: true,
				repeat: -1,
				delay: stagger,
				ease: "Sine.easeInOut",
			})
		);
		this.#timers.push(
			sprite.scene.time.addEvent({
				delay: Math.max(0, this.#telegraphTime - flashTime),
				callback: () => {
					marker.setTintFill(0xffffff);
					marker.setAlpha(1);
				},
			})
		);
	}

	// Keep markers on screen as the camera follows the player.
	update(sprite: Phaser.GameObjects.Sprite): void {
		if (this.#markers.length === 0) {
			return;
		}
		const x = this.#getMarkerX(sprite);
		this.#markers.forEach((marker) => marker.setX(x));
	}

	#getMarkerX(sprite: Phaser.GameObjects.Sprite): number {
		const markerInset = 24;
		const wallX = this.#getStartPosition(0).x;
		const view = sprite.scene.cameras.main.worldView;
		return this.#direction === "right"
			? Math.max(wallX, view.left) + markerInset
			: Math.min(wallX, view.right) - markerInset;
	}

	#removeMarkers(): void {
		this.#markerTweens.forEach((tween) => tween.remove());
		this.#markerTweens = [];
		this.#markers.forEach((marker) => marker.destroy());
		this.#markers = [];
	}

	#shootFire(
		sprite: Phaser.GameObjects.Sprite,
		count: number,
		startX?: number
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const activeRoom = getActiveRoom();
		if (!activeRoom?.x || !activeRoom.width) {
			throw new Error("Cannot work outside of room");
		}
		const position = this.#getStartPosition(count);
		position.x = startX ?? position.x;
		const endX =
			this.#direction === "right"
				? activeRoom.x + activeRoom.width
				: activeRoom.x;
		const effect = sprite.scene.add.sprite(
			position.x,
			position.y,
			"fire-power",
			0
		);
		sprite.scene.physics.add.existing(effect);
		effect.setDepth(config.effectDepth);
		effect.anims.play(
			{
				key: "fire-power",
				repeat: -1,
			},
			true
		);
		const fireSound = sprite.scene.sound.add("fire", { volume: 0.4 });
		fireSound.play();
		if (!isDynamicSprite(effect)) {
			throw new Error("Could not update fire ball");
		}
		effect.setDisplaySize(effect.body.width * 0.8, effect.body.height * 0.8);
		effect.body.setSize(effect.body.width * 0.5, effect.body.height * 0.5);
		if (this.#colorTint) {
			effect.setTint(this.#colorTint);
		}

		// Move effect
		sprite.scene.tweens.add({
			targets: effect,
			x: endX,
			// Keep the same pace when starting partway across the room.
			duration: (this.#speed * Math.abs(endX - position.x)) / activeRoom.width,
			onComplete: () => {
				fireSound?.stop();
				effect?.destroy();
			},
		});

		if (this.#hitsWalls) {
			// Often the sprite will be right next to a wall and the effect will hit
			// the wall immediately, so we make it ignore walls for a brief moment
			// after launch.
			let allowHitWalls = false;
			sprite.scene.time.addEvent({
				delay: 1000,
				callback: () => {
					allowHitWalls = true;
				},
			});
			const landLayer = getMap().getLayer("Background");
			if (!landLayer) {
				throw new Error("Could not find bg layer for RangedFireBall");
			}
			const stuffLayer = getMap().getLayer("Stuff");
			if (!stuffLayer) {
				throw new Error("Could not find stuff layer for RangedFireBall");
			}
			sprite.scene.physics.add.collider(
				effect,
				stuffLayer.tilemapLayer,
				() => {
					makeFireExplosion(sprite.scene, effect.body.center);
					fireSound?.stop();
					effect?.destroy();
				},
				() => {
					return allowHitWalls;
				}
			);
			sprite.scene.physics.add.collider(
				effect,
				landLayer.tilemapLayer,
				() => {
					makeFireExplosion(sprite.scene, effect.body.center);
					fireSound?.stop();
					effect?.destroy();
				},
				(_, tile) => {
					return allowHitWalls && doesTileBlockFire(tile);
				}
			);
		}

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
		});

		sprite.once(Events.MonsterDying, () => {
			fireSound?.stop();
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			fireSound?.stop();
			effect?.destroy();
		});
	}
}

export class RangedFireBall implements Behavior {
	#speed = 50;
	#postAttackTime = 1000;
	#hitsWalls = false;
	#forceDirectionDegree: number | undefined = undefined;
	#colorTint: number | undefined;
	#count: number = 1;
	#spread: number[] | undefined;
	name: string;

	constructor(
		name: string,
		config?: {
			speed?: number;
			postAttackTime?: number;
			hitsWalls?: boolean;
			forceDirectionDegree?: number;
			colorTint?: number;
			count?: number;
			/**
			 * Fire a fan of fireballs at once: one at each of these angles (in
			 * degrees) away from the direction of the player.
			 */
			spread?: number[];
		}
	) {
		this.name = name;
		this.#speed = config?.speed ?? this.#speed;
		this.#postAttackTime = config?.postAttackTime ?? this.#postAttackTime;
		this.#hitsWalls = config?.hitsWalls ?? this.#hitsWalls;
		this.#forceDirectionDegree = config?.forceDirectionDegree;
		this.#colorTint = config?.colorTint;
		this.#count = config?.count ?? this.#count;
		this.#spread = config?.spread;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		for (let i = 0; i < this.#count; i++) {
			sprite.scene.time.addEvent({
				delay: this.#postAttackTime * i,
				callback: () => {
					this.#shootFire(sprite);
				},
			});
		}
		sprite.scene.time.addEvent({
			delay: this.#postAttackTime * this.#count,
			callback: () => {
				goToNextState();
			},
		});
	}

	#shootFire(sprite: Phaser.GameObjects.Sprite): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		if (!this.#spread) {
			this.#launch(sprite, this.#forceDirectionDegree);
			return;
		}
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		const aim = Phaser.Math.RadToDeg(
			Phaser.Math.Angle.BetweenPoints(
				sprite.body.center,
				playerDamageHitbox.body.center
			)
		);
		this.#spread.forEach((angle) => this.#launch(sprite, aim + angle));
	}

	/**
	 * Launch one fireball, toward the player if there's no direction.
	 */
	#launch(
		sprite: Phaser.GameObjects.Sprite,
		directionDegree: number | undefined
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		sprite.scene.anims.create({
			key: "fire-power",
			frames: sprite.anims.generateFrameNumbers("fire-power"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"fire-power",
			0
		);
		sprite.scene.physics.add.existing(effect);
		effect.setDepth(config.effectDepth);
		effect.anims.play(
			{
				key: "fire-power",
				repeat: 20,
			},
			true
		);
		const fireSound = sprite.scene.sound.add("fire", { volume: 0.4 });
		fireSound.play();
		if (!isDynamicSprite(effect)) {
			throw new Error("Could not update fire ball");
		}
		effect.setDisplaySize(effect.body.width * 0.8, effect.body.height * 0.8);
		effect.body.setSize(effect.body.width * 0.5, effect.body.height * 0.5);
		if (this.#colorTint) {
			effect.setTint(this.#colorTint);
		}

		if (undefined === directionDegree) {
			const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
			sprite.scene.physics.moveToObject(
				effect,
				playerDamageHitbox,
				this.#speed
			);
		}
		if (undefined !== directionDegree) {
			const velocity = sprite.scene.physics.velocityFromAngle(
				directionDegree,
				1
			);
			effect.body.setVelocity(
				velocity.x * this.#speed,
				velocity.y * this.#speed
			);
		}

		if (this.#hitsWalls) {
			// Often the sprite will be right next to a wall and the effect will hit
			// the wall immediately, so we make it ignore walls for a brief moment
			// after launch.
			let allowHitWalls = false;
			sprite.scene.time.addEvent({
				delay: 1000,
				callback: () => {
					allowHitWalls = true;
				},
			});
			const landLayer = getMap().getLayer("Background");
			if (!landLayer) {
				throw new Error("Could not find bg layer for RangedFireBall");
			}
			const stuffLayer = getMap().getLayer("Stuff");
			if (!stuffLayer) {
				throw new Error("Could not find stuff layer for RangedFireBall");
			}
			sprite.scene.physics.add.collider(
				effect,
				stuffLayer.tilemapLayer,
				() => {
					makeFireExplosion(sprite.scene, effect.body.center);
					fireSound?.stop();
					effect?.destroy();
				},
				() => {
					return allowHitWalls;
				}
			);
			sprite.scene.physics.add.collider(
				effect,
				landLayer.tilemapLayer,
				() => {
					makeFireExplosion(sprite.scene, effect.body.center);
					fireSound?.stop();
					effect?.destroy();
				},
				(_, tile) => {
					return allowHitWalls && doesTileBlockFire(tile);
				}
			);
		}

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			fireSound?.stop();
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			effect.destroy();
		});

		sprite.once(Events.MonsterDying, () => {
			fireSound?.stop();
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			fireSound?.stop();
			effect?.destroy();
		});

		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			fireSound?.stop();
			effect?.destroy();
		});
	}
}

export class RangedIceBall implements Behavior {
	#speed = 50;
	#postAttackTime = 1000;
	name: string;

	constructor(name: string, speed: number, postAttackTime: number) {
		this.name = name;
		this.#speed = speed;
		this.#postAttackTime = postAttackTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.scene.anims.create({
			key: "ice_ball",
			frames: sprite.anims.generateFrameNumbers("ice_ball"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"ice_ball",
			0
		);
		sprite.scene.physics.add.existing(effect);
		effect.setDepth(config.effectDepth);
		effect.anims.play(
			{
				key: "ice_ball",
				repeat: 20,
			},
			true
		);
		sprite.scene.sound.play("ice");
		if (!isDynamicSprite(effect)) {
			throw new Error("Could not update ice ball");
		}
		effect.setDisplaySize(effect.body.width * 0.8, effect.body.height * 0.8);
		effect.body.setSize(effect.body.width * 0.5, effect.body.height * 0.5);
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.moveToObject(effect, playerDamageHitbox, this.#speed);

		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			sprite?.scene?.sound.stopByKey("ice");
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			effect.destroy();
		});

		sprite.once(Events.MonsterDying, () => {
			sprite.scene?.sound.stopByKey("ice");
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			sprite.scene?.sound.stopByKey("ice");
			effect?.destroy();
		});

		sprite.scene.time.addEvent({
			delay: this.#postAttackTime,
			callback: () => {
				goToNextState();
			},
		});

		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			sprite?.scene?.sound?.stopByKey("ice");
			effect?.destroy();
		});
	}
}

export class WalkWithFire implements Behavior {
	#enemySpeed = 12;
	#minWalkTime = 20_000;
	#maxWalkTime = 25_000;
	#fireLifetime = 5_000;
	name: string;
	#walkSound: Sound;
	#walkBehavior: Behavior;
	#dropFireTimer: Phaser.Time.TimerEvent;

	constructor(
		name: string,
		config?: {
			speed?: number;
			minWalkTime?: number;
			maxWalkTime?: number;
			walkSound?: Sound;
		}
	) {
		this.name = name;
		if (config?.speed) {
			this.#enemySpeed = config.speed;
		}
		if (config?.minWalkTime) {
			this.#minWalkTime = config.minWalkTime;
		}
		if (config?.maxWalkTime) {
			this.#maxWalkTime = config.maxWalkTime;
		}
		if (config?.walkSound) {
			this.#walkSound = config.walkSound;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#walkBehavior = new RandomlyWalk("walk-in-WalkWithFire", {
			speed: this.#enemySpeed,
			minWalkTime: this.#maxWalkTime,
			maxWalkTime: this.#maxWalkTime,
			walkSound: this.#walkSound,
		});
		this.#walkBehavior.init(sprite, () => ({}), enemyManager);

		this.#dropFireTimer = sprite.scene.time.addEvent({
			delay: 1000,
			repeat: -1,
			callback: () => {
				this.#dropFire(sprite);
			},
		});

		sprite.scene.time.addEvent({
			delay: this.#getWalkingTime(),
			callback: () => {
				this.#dropFireTimer.remove();
				goToNextState();
			},
		});
	}

	#dropFire(
		sprite: Phaser.GameObjects.Sprite
	): Phaser.GameObjects.Sprite | undefined {
		if (!isDynamicSprite(sprite)) {
			return undefined;
		}
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"fire-power",
			0
		);
		sprite.scene.physics.add.existing(effect);
		effect.setDepth(config.effectDepth);
		sprite.scene.anims.create({
			key: "fire-power",
			frames: sprite.anims.generateFrameNumbers("fire-power"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
		});
		effect.anims.play(
			{
				key: "fire-power",
				repeat: -1,
			},
			true
		);
		if (!isDynamicSprite(effect)) {
			throw new Error("Could not update fire ball");
		}
		effect.setDisplaySize(effect.body.width * 0.5, effect.body.height * 0.5);
		effect.body.setSize(effect.body.width * 0.4, effect.body.height * 0.4);

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
		});

		MainEvents.once(Events.LeavingRoom, () => {
			effect?.destroy();
		});

		sprite.scene.time.addEvent({
			delay: this.#fireLifetime,
			callback: () => {
				effect?.destroy();
			},
		});

		return effect;
	}

	#getWalkingTime(): number {
		return Phaser.Math.Between(this.#minWalkTime, this.#maxWalkTime);
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		_goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	) {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		this.#walkBehavior?.update?.(sprite, () => ({}), enemyManager);
	}

	cleanUp(sprite: Phaser.GameObjects.Sprite, enemyManager: EnemyManager) {
		this.#walkBehavior?.cleanUp?.(sprite, enemyManager);
	}
}

export class IceBeam implements Behavior {
	iceMeltTime = 4000;
	attackSpeed = 150;
	name: string;

	#targetPosition:
		| { x: number; y: number }
		| (() => { x: number; y: number } | undefined)
		| undefined;

	constructor(
		name: string,
		attackSpeed: number,
		options?: {
			// Fire here instead of at the player. A function is called when the
			// beam fires (eg: to use where a LaserSight aimed).
			targetPosition?:
				{ x: number; y: number } | (() => { x: number; y: number } | undefined);
		}
	) {
		this.name = name;
		this.attackSpeed = attackSpeed;
		this.#targetPosition = options?.targetPosition;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		// The beam ends when it hits the player or when its animation finishes,
		// whichever comes first.
		let hasFinished = false;
		const finish = () => {
			if (hasFinished) {
				return;
			}
			hasFinished = true;
			goToNextState();
		};
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		sprite.scene.anims.create({
			key: "ice_beam",
			frames: sprite.anims.generateFrameNumbers("ice_beam"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		const effect = sprite.scene.add.sprite(
			sprite.body.center.x,
			sprite.body.center.y,
			"ice_beam",
			0
		);
		sprite.scene.physics.add.existing(effect);
		effect.setDepth(config.effectDepth);
		effect.anims.play(
			{
				key: "ice_beam",
				repeat: 4,
			},
			true
		);
		sprite.scene.sound.play("ice");
		if (!isDynamicSprite(effect)) {
			throw new Error("Could not update ice beam");
		}
		effect.setDisplaySize(effect.body.width * 0.8, effect.body.height * 0.8);
		effect.body.setSize(effect.body.width * 0.5, effect.body.height * 0.5);
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		const target =
			(typeof this.#targetPosition === "function"
				? this.#targetPosition()
				: this.#targetPosition) ?? playerDamageHitbox;
		sprite.scene.physics.moveTo(effect, target.x, target.y, this.attackSpeed);

		const landLayer = getMap().getLayer("Background");
		if (!landLayer) {
			throw new Error("Could not find land layer for ice beam");
		}
		sprite.scene.physics.add.overlap(
			effect,
			landLayer.tilemapLayer,
			(_, tile) => {
				if (!isTilemapTile(tile)) {
					return;
				}
				freezeWaterTile(sprite.scene, tile, this.iceMeltTime);
			}
		);

		sprite.scene.physics.add.overlap(playerDamageHitbox, effect, () => {
			sprite.scene?.sound.stopByKey("freeze");
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			effect.destroy();

			finish();
		});

		sprite.once(Events.MonsterDying, () => {
			sprite.scene?.sound.stopByKey("freeze");
			effect?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			sprite.scene?.sound.stopByKey("freeze");
			effect?.destroy();
		});
		effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
			sprite.scene?.sound.stopByKey("freeze");
			effect?.destroy();

			finish();
		});
	}
}

/**
 * Turn a water tile into ice that the player can walk on. It melts back after
 * `meltTime`, but never out from under the player.
 */
export function freezeWaterTile(
	scene: Phaser.Scene,
	tile: Phaser.Tilemaps.Tile,
	meltTime: number
) {
	if (!isTileWithPropertiesObject(tile) || !tile.properties.isWater) {
		return;
	}
	scene.sound.play("freeze");
	const iceTileFrame = 284;
	getMap().removeTile(tile, iceTileFrame);
	scene.time.addEvent({
		delay: meltTime,
		callback: () => meltFrozenTile(scene, tile, meltTime),
	});
}

function meltFrozenTile(
	scene: Phaser.Scene,
	tile: Phaser.Tilemaps.Tile,
	meltTime: number
) {
	if (!isTileWithPropertiesObject(tile) || !tile.properties.isWater) {
		return;
	}
	const player = getPlayerOrThrow();
	if (scene.physics.overlapTiles(player, [tile])) {
		// Do not melt the tile we stand on.
		scene.time.addEvent({
			delay: meltTime,
			callback: () => meltFrozenTile(scene, tile, meltTime),
		});
		return;
	}

	getMap().removeTile(tile);
	getMap().putTileAt(tile, tile.x, tile.y, true, tile.layer.name);
	const landLayer = getMap().getLayer("Background");
	if (!landLayer) {
		throw new Error("Could not find land layer for ice beam");
	}
	landLayer.tilemapLayer.setCollisionByProperty({ collides: true });
}

/**
 * Freeze the water around the monster so the player can walk up to it.
 */
export class FreezeWater implements Behavior {
	name: string;
	#radius = 32;
	#meltTime = 4000;

	constructor(
		name: string,
		config?: {
			// How far from the monster's center to freeze.
			radius?: number;
			meltTime?: number;
		}
	) {
		this.name = name;
		this.#radius = config?.radius ?? this.#radius;
		this.#meltTime = config?.meltTime ?? this.#meltTime;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const center = sprite.body.center;
		const tiles = getMap().getTilesWithinShape(
			new Phaser.Geom.Circle(center.x, center.y, this.#radius),
			{},
			undefined,
			"Background"
		);
		tiles?.forEach((tile) =>
			freezeWaterTile(sprite.scene, tile, this.#meltTime)
		);
		goToNextState();
	}
}

function getWalkAnimationKeyForDirection(direction: SpriteDirection): string {
	switch (direction) {
		case SpriteUp:
			return "up";
		case SpriteRight:
			return "right";
		case SpriteDown:
			return "down";
		case SpriteLeft:
			return "left";
	}
}

export class SwoopAttack implements Behavior {
	name: string;
	#followTime: number | undefined;
	#awareDistance: number | undefined;
	#speed: number = 10;
	#maxSpeed: number = 30;
	#lastDistance = 0;
	#timer: Phaser.Time.TimerEvent | undefined;
	walkSound: Sound;

	constructor(
		name: string,
		config?: {
			speed?: number;
			maxSpeed?: number;
			followTime?: number;
			awareDistance?: number;
		}
	) {
		this.name = name;
		if (config?.followTime) {
			this.#followTime = config.followTime;
		}
		if (config?.awareDistance) {
			this.#awareDistance = config.awareDistance;
		}
		if (config?.speed) {
			this.#speed = config.speed;
		}
		if (config?.maxSpeed) {
			this.#maxSpeed = config.maxSpeed;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}

		this.walkSound = sprite.scene.sound.add("wind", {
			loop: true,
			rate: 1.5,
			volume: 0.5,
		});

		if (this.#followTime) {
			this.#timer = sprite.scene.time.addEvent({
				delay: this.#followTime,
				callback: () => {
					sprite?.body?.setVelocity(0);

					goToNextState();
				},
			});
		}
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		if (!player.body) {
			return;
		}
		if (sprite.data.get(DataKeys.Stunned)) {
			return;
		}

		const distance = Phaser.Math.Distance.BetweenPoints(
			sprite.body.center,
			player.body.center
		);
		if (this.#awareDistance) {
			if (distance > this.#awareDistance) {
				sprite.body.stop();

				goToNextState();
				return;
			}
		}

		// If we are extremely close we don't need to change course.
		if (distance < 10) {
			return;
		}

		// If the distance is decreasing we don't need to change course.
		if (distance < this.#lastDistance) {
			return;
		}
		this.#lastDistance = distance;

		if (!this.walkSound.isPlaying) {
			this.walkSound.play();
		}
		sprite.scene.physics.accelerateTo(
			sprite,
			player.body.center.x,
			player.body.center.y,
			this.#speed,
			this.#maxSpeed,
			this.#maxSpeed
		);
		const direction = getDirectionOfSpriteMovement(sprite.body);
		if (!direction) {
			return;
		}
		sprite.data.set("direction", direction);
		sprite.anims.play(
			{
				key: getWalkAnimationKeyForDirection(direction),
				frameRate: 1,
			},
			true
		);
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
		this.walkSound?.stop();
		this.walkSound?.destroy();
	}
}

export class FollowPlayer implements Behavior {
	name: string;
	#followTime: number | undefined;
	#awareDistance: number | undefined;
	#stopWhenCloseDistance: number | undefined;
	#speed: number = 30;
	#sensor: Sensor;
	#timer: Phaser.Time.TimerEvent | undefined;
	#walkSound = "water-walk";

	constructor(
		name: string,
		config?: {
			speed?: number;
			followTime?: number;
			awareDistance?: number;
			stopWhenCloseDistance?: number;
			walkSound?: string;
		}
	) {
		this.name = name;
		this.#walkSound = config?.walkSound ?? this.#walkSound;
		if (config?.followTime) {
			this.#followTime = config.followTime;
		}
		if (config?.awareDistance) {
			this.#awareDistance = config.awareDistance;
		}
		if (config?.speed) {
			this.#speed = config.speed;
		}
		if (config?.stopWhenCloseDistance) {
			this.#stopWhenCloseDistance = config.stopWhenCloseDistance;
		}
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		this.#sensor = new Sensor(sprite);

		if (this.#followTime) {
			this.#timer = sprite.scene.time.addEvent({
				delay: this.#followTime,
				callback: () => {
					this.#timer = undefined;
					sprite?.body?.setVelocity(0);

					goToNextState();
				},
			});
		}
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		if (!player.body) {
			return;
		}
		if (sprite.data.get(DataKeys.Stunned)) {
			return;
		}

		this.#sensor.setDirections(
			getCardinalDirectionsFromVector(
				sprite.body.center.x,
				sprite.body.center.y,
				player.body.center.x,
				player.body.center.y
			)
		);
		this.#sensor.update();

		// If overlapping a hole, stop.
		const landLayer = TilemapLayer.get("Background");
		let tiles = landLayer ? this.#sensor.getOverlappingTiles(landLayer) : [];
		if (
			!sprite.data.get(DataKeys.Flying) &&
			tiles.some((tile) => tile.properties.isHole)
		) {
			sprite.body.stop();
			return;
		}

		const distance = Phaser.Math.Distance.BetweenPoints(
			sprite.body.center,
			player.body.center
		);
		if (this.#awareDistance) {
			if (distance > this.#awareDistance) {
				sprite.scene?.sound.stopByKey(this.#walkSound);
				sprite.body.stop();

				goToNextState();
				return;
			}
		}

		// If we are extremely close we don't need to change course.
		if (this.#stopWhenCloseDistance && distance < this.#stopWhenCloseDistance) {
			sprite.scene?.sound.stopByKey(this.#walkSound);
			sprite.body.stop();

			goToNextState();
			return;
		}
		if (distance < 10) {
			return;
		}

		sprite.scene.physics.moveTo(
			sprite,
			player.body.center.x,
			player.body.center.y,
			this.#speed
		);
		if (
			!(sprite.scene.sound?.getAllPlaying() ?? []).some(
				(sound) => sound.key === this.#walkSound
			)
		) {
			sprite.scene?.sound.play(this.#walkSound);
		}
		const direction = getDirectionOfSpriteMovement(sprite.body);
		if (direction === null) {
			return;
		}
		sprite.data.set("direction", direction);
		sprite.anims.play(getWalkAnimationKeyForDirection(direction), true);
	}

	cleanUp(sprite: Phaser.GameObjects.Sprite) {
		// If we stopped early, don't let the follow timer end some later behavior.
		this.#timer?.remove();
		this.#timer = undefined;
		this.#sensor.destroy();
		if (isDynamicSprite(sprite)) {
			sprite?.scene?.sound.stopByKey(this.#walkSound);
			sprite?.body.stop();
			sprite?.anims.stop();
		}
	}
}

function createRandomWalkingDirection(
	sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
): SpriteDirection {
	const previousDirection: SpriteDirection | undefined =
		sprite.data.get("direction");
	let direction = Phaser.Math.Between(0, 3);
	if (previousDirection !== undefined) {
		while (direction === previousDirection) {
			direction = Phaser.Math.Between(0, 3);
		}
	}
	return direction as SpriteDirection;
}

function getWalkingDirectionUpDown(
	sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
): SpriteDirection {
	const previousDirection: SpriteDirection | undefined =
		sprite.data.get("direction");
	let direction = Phaser.Math.Between(0, 1) === 1 ? SpriteUp : SpriteDown;
	if (previousDirection !== undefined) {
		while (direction === previousDirection) {
			direction = Phaser.Math.Between(0, 1) === 1 ? SpriteUp : SpriteDown;
		}
	}
	return direction as SpriteDirection;
}

function getWalkingDirectionTowardRoomCenter(
	sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
): SpriteDirection {
	const room = getActiveRoom();
	if (room?.x === undefined || room.width === undefined) {
		return getWalkingDirectionLeftRight(sprite);
	}
	return sprite.body.center.x < room.x + room.width / 2
		? SpriteRight
		: SpriteLeft;
}

function getWalkingDirectionLeftRight(
	sprite: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody
): SpriteDirection {
	const previousDirection: SpriteDirection | undefined =
		sprite.data.get("direction");
	let direction = Phaser.Math.Between(0, 1) === 1 ? SpriteLeft : SpriteRight;
	if (previousDirection !== undefined) {
		while (direction === previousDirection) {
			direction = Phaser.Math.Between(0, 1) === 1 ? SpriteLeft : SpriteRight;
		}
	}
	return direction as SpriteDirection;
}

class Seeker extends Phaser.Physics.Arcade.Sprite {
	#speed = 50;
	#beingDestroyed = false;

	constructor(
		scene: Phaser.Scene,
		sprite: Phaser.GameObjects.Sprite,
		x: number,
		y: number,
		texture: string,
		initialFrame: number,
		speed: number
	) {
		super(scene, x, y, texture, initialFrame);
		this.#speed = speed;
		this.init(sprite);
		this.addToDisplayList();
		this.addToUpdateList();
	}

	init(sprite: Phaser.GameObjects.Sprite): void {
		this.scene.anims.create({
			key: "green-ball",
			frames: this.anims.generateFrameNumbers("green-ball"),
			frameRate: 50,
			showOnStart: true,
			hideOnComplete: true,
			yoyo: true,
		});
		this.scene.physics.add.existing(this);
		this.setDepth(config.effectDepth);
		this.anims.play(
			{
				key: "green-ball",
				repeat: -1,
			},
			true
		);
		if (!isDynamicSprite(this)) {
			throw new Error("Could not update plant ball");
		}
		this.scene.sound.play("fire-loop");
		this.setDisplaySize(this.body.width * 0.8, this.body.height * 0.8);
		this.body.setSize(this.body.width * 0.5, this.body.height * 0.5);

		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		this.scene.physics.add.overlap(playerDamageHitbox, this, () => {
			this.scene?.sound?.stopByKey("fire-loop");
			MainEvents.emit(Events.EnemyHitPlayer, { source: sprite, damage: 1 });
			this.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			this.destroy();
		});

		const sword = getPhysicsSpriteOrThrow("sword");
		this.scene.physics.add.overlap(sword, this, () => {
			if (!sword.data.get(DataKeys.SwordAttackActive)) {
				return;
			}
			this.body.stop();
			this.#beingDestroyed = true;
			this.setVisible(false);

			this.scene.anims.create({
				key: "fire-power",
				frames: this.anims.generateFrameNumbers("fire-power"),
				frameRate: 50,
				showOnStart: true,
				hideOnComplete: true,
			});
			const effect = this.scene.add.sprite(
				this.body.center.x,
				this.body.center.y,
				"fire-power",
				0
			);
			effect.setDepth(config.effectDepth);
			effect.anims.play("fire-power", true);
			effect.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
				this.scene?.sound?.stopByKey("fire-loop");
				effect.destroy();
				this.destroy();
			});
		});
	}

	preUpdate(time: number, delta: number): void {
		super.preUpdate(time, delta);
		if (this.#beingDestroyed) {
			return;
		}
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		this.scene?.physics.moveToObject(this, playerDamageHitbox, this.#speed);
	}
}

export class ThrowRocks implements Behavior {
	#speed = 500;
	#delayBeforeEnd = 1000;
	#delayBetweenRocks = 600;
	#isEnding = false;
	#rockCount = 3;
	#animate = true;
	#aroundMonster: { minRadius: number; maxRadius: number } | undefined;
	#sprite: Phaser.GameObjects.Sprite;
	#rocksCreated: Phaser.GameObjects.Sprite[] = [];
	#enemyManager: EnemyManager;
	name: string;

	constructor(
		name: string,
		config: {
			speed: number;
			rockCount: number;
			delayBeforeEnd: number;
			delayBetweenRocks: number;
			// Play the sprite's "throwrock" animation for each rock.
			animate?: boolean;
			// Drop rocks at random spots this far from the monster instead of on
			// the player.
			aroundMonster?: { minRadius: number; maxRadius: number };
		}
	) {
		this.name = name;
		this.#animate = config.animate ?? this.#animate;
		this.#aroundMonster = config.aroundMonster;
		this.#speed = config.speed;
		this.#rockCount = config.rockCount;
		this.#delayBeforeEnd = config.delayBeforeEnd;
		this.#delayBetweenRocks = config.delayBetweenRocks;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		_: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}

		this.#sprite = sprite;
		this.#enemyManager = enemyManager;

		this.dropRock(this.createRock());
	}

	createRock() {
		if (this.#animate) {
			this.#sprite.anims.play("throwrock");
		}
		const landing = this.#getLandingPoint();
		const rock = this.#sprite.scene.add.sprite(
			landing.x,
			landing.y,
			"dungeon_tiles_sprites",
			865
		);
		this.#sprite.scene.physics.add.existing(rock);
		if (!isDynamicSprite(rock)) {
			throw new Error("Could not create rock");
		}
		this.#sprite.once(Events.MonsterDying, () => {
			rock?.destroy();
		});
		MainEvents.once(Events.LeavingRoom, () => {
			rock?.destroy();
		});
		this.#rocksCreated.push(rock);
		return rock;
	}

	#getLandingPoint(): { x: number; y: number } {
		if (!this.#aroundMonster || !isDynamicSprite(this.#sprite)) {
			return getPlayerDamageHitboxOrThrow().body.center;
		}
		const { minRadius, maxRadius } = this.#aroundMonster;
		const angle = Phaser.Math.FloatBetween(0, Math.PI * 2);
		const distance = Phaser.Math.Between(minRadius, maxRadius);
		const point = {
			x: this.#sprite.body.center.x + Math.cos(angle) * distance,
			y: this.#sprite.body.center.y + Math.sin(angle) * distance,
		};
		// Keep rocks off the room's outer walls.
		const room = getActiveRoom();
		if (
			room?.x === undefined ||
			room.y === undefined ||
			room.width === undefined ||
			room.height === undefined
		) {
			return point;
		}
		const wallSize = 16;
		return {
			x: Phaser.Math.Clamp(
				point.x,
				room.x + wallSize * 1.5,
				room.x + room.width - wallSize * 1.5
			),
			y: Phaser.Math.Clamp(
				point.y,
				room.y + wallSize * 1.5,
				room.y + room.height - wallSize * 1.5
			),
		};
	}

	dropRock(tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		// Mark where the rock will land.
		const shadow = createShadowSprite({
			scene: this.#sprite.scene,
			x: tile.x,
			y: tile.y,
		});
		tile.once(Phaser.GameObjects.Events.DESTROY, () => shadow.destroy());

		tile.setVisible(true);
		const tileFinalHeight = tile.y;
		const tileInitialHeight = 70;
		const tileInitialAlpha = 0.4;
		let height = tile.y - tileInitialHeight;
		let alpha = tileInitialAlpha;
		tile.setAlpha(alpha);
		tile.setPosition(tile.x, height);
		this.#sprite.scene.cameras.main.shake(200, 0.004);
		vibrate(this.#sprite.scene, 1, 200);
		this.#sprite.scene.tweens.add({
			targets: tile,
			x: tile.x,
			y: tileFinalHeight,
			duration: this.#speed,
			onComplete: () => {
				shadow.destroy();
				this.showRock(tile);
				this.#sprite.scene?.sound.play("rock-destroy", {
					loop: false,
					volume: 0.5,
				});
				this.#rockCount -= 1;
				if (this.#rockCount > 0) {
					this.#sprite.scene?.time.addEvent({
						delay: this.#delayBetweenRocks,
						callback: () => {
							this.dropRock(this.createRock());
						},
					});
				}
			},
		});
	}

	showRock(tile: Phaser.Types.Physics.Arcade.SpriteWithDynamicBody) {
		tile.setAlpha(1);
		tile.body.pushable = false;

		const player = getPlayerOrThrow();
		const playerDamageHitbox = getPlayerDamageHitboxOrThrow();
		if (this.#sprite.scene?.physics.overlap(playerDamageHitbox, tile)) {
			MainEvents.emit(Events.EnemyHitPlayer, {
				source: this.#sprite,
				damage: 1,
			});
		}
		this.#sprite.scene?.physics.add.collider(player, tile);
		this.#sprite.scene?.physics.add.collider(this.#enemyManager.enemies, tile);
	}

	waitAndEnd(goToNextState: BehaviorCompleteCallback) {
		if (this.#isEnding) {
			return;
		}
		this.#isEnding = true;

		this.#sprite.scene?.time.addEvent({
			delay: this.#delayBeforeEnd,
			callback: () => {
				this.#rocksCreated.forEach((rock) => {
					this.#sprite.scene?.sound.play("rock-destroy", {
						loop: false,
						volume: 0.5,
					});
					rock?.setOrigin(0.6, 0.5);
					rock?.anims?.play("explode", true);
					this.#sprite.scene?.cameras.main.shake(200, 0.004);
					vibrate(this.#sprite.scene, 1, 200);
					rock?.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
						rock.destroy();
					});
				});

				goToNextState();
			},
		});
	}

	update(
		_: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (this.#rockCount === 0) {
			this.waitAndEnd(goToNextState);
		}
	}
}

export class Selector implements Behavior {
	name: string;
	#currentCreatorIndex: number = 0;
	#creators: Array<() => Behavior>;
	#behavior: Behavior | undefined;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			creators: Array<() => Behavior>;
		}
	) {
		this.name = name;
		this.#creators = config.creators;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		this.#progressBehaviors();
	}

	#progressBehaviors(): void {
		let creator =
			this.#currentCreatorIndex < this.#creators.length
				? this.#creators[this.#currentCreatorIndex]
				: undefined;
		this.#currentCreatorIndex += 1;
		if (!creator) {
			// We only get here if all children have failed, which means the Selector failed.
			this.#goToNextState(false);
			return;
		}
		this.#behavior = creator();
		this.#startBehavior();
	}

	#startBehavior(): void {
		if (!this.#behavior) {
			throw new Error("Behavior was not set in Selector startBehavior");
		}
		this.#behavior.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		if (!this.#behavior) {
			throw new Error("Behavior was not set in Selector behaviorFinished");
		}
		this.#behavior.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
		if (success) {
			// A child succeeded, which means the Selector suceeded and we stop.
			this.#goToNextState(true);
			return;
		}
		this.#progressBehaviors();
	}

	update(): void {
		this.#behavior?.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#creators = [];
		this.#currentCreatorIndex = 0;
	}
}

export class Sequence implements Behavior {
	name: string;
	#currentCreatorIndex: number = 0;
	#creators: Array<() => Behavior>;
	#loopIf?: () => boolean;
	#behavior: Behavior | undefined;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			creators: Array<() => Behavior>;
			loopIf?: () => boolean;
		}
	) {
		this.name = name;
		this.#creators = config.creators;
		this.#loopIf = config.loopIf;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		this.#progressBehaviors();
	}

	#progressBehaviors(): void {
		let creator =
			this.#currentCreatorIndex < this.#creators.length
				? this.#creators[this.#currentCreatorIndex]
				: undefined;
		if (!creator && this.#loopIf?.()) {
			this.#currentCreatorIndex = 0;
			creator = this.#creators[this.#currentCreatorIndex];
		}
		if (!creator) {
			this.#goToNextState(true);
			return;
		}
		this.#behavior = creator();
		this.#currentCreatorIndex += 1;
		this.#startBehavior();
	}

	#startBehavior(): void {
		if (!this.#behavior) {
			throw new Error("Behavior was not set in Sequence startBehavior");
		}
		this.#behavior.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		if (!this.#behavior) {
			throw new Error("Behavior was not set in Sequence behaviorFinished");
		}
		this.#behavior.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
		if (success === false && this.#loopIf?.()) {
			this.#currentCreatorIndex = 0;
			this.#progressBehaviors();
			return;
		}
		if (success === false) {
			this.#goToNextState(false);
			return;
		}
		this.#progressBehaviors();
	}

	update(): void {
		this.#behavior?.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#creators = [];
		this.#currentCreatorIndex = 0;
	}
}

export class Condition implements Behavior {
	name: string;
	#condition: () => boolean;
	#onSuccess: () => Behavior;
	#onFailure?: () => Behavior;
	#behavior?: Behavior;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			condition: () => boolean;
			onSuccess: () => Behavior;
			onFailure?: () => Behavior;
		}
	) {
		this.name = name;
		this.#condition = config.condition;
		this.#onSuccess = config.onSuccess;
		this.#onFailure = config.onFailure;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		if (this.#condition()) {
			this.#behavior = this.#onSuccess();
		} else {
			this.#behavior = this.#onFailure?.();
		}
		if (!this.#behavior) {
			this.#behaviorFinished();
			return;
		}
		this.#startBehavior();
	}

	#startBehavior(): void {
		this.#behavior?.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#goToNextState(success);
	}

	update(): void {
		this.#behavior?.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
	}
}

export class Repeat implements Behavior {
	name: string;
	#count: number;
	#currentBehaviorCount: number = 0;
	#createBehavior: () => Behavior;
	#behavior: Behavior;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			count: number;
			createBehavior: () => Behavior;
		}
	) {
		this.name = name;
		this.#count = config.count;
		this.#createBehavior = config.createBehavior;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		this.#behavior = this.#createBehavior();
		this.#startBehavior();
	}

	#startBehavior(): void {
		this.#behavior.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		if (!success) {
			// A child failed, which means the Repeat failed and we stop.
			this.#goToNextState(false);
			return;
		}
		this.#currentBehaviorCount += 1;
		if (this.#currentBehaviorCount < this.#count) {
			this.#behavior.cleanUp?.(this.#sprite, this.#enemyManager);
			this.#behavior = this.#createBehavior();
			this.#startBehavior();
			return;
		}
		this.#goToNextState();
		return;
	}

	update(): void {
		this.#behavior.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		this.#behavior.cleanUp?.(this.#sprite, this.#enemyManager);
	}
}

/**
 * Darken the room (so the player can only see what's near them) while the
 * child runs. The lights come back on when it finishes or is interrupted, eg:
 * if the monster dies or the player leaves the room.
 *
 * With `glowColor` the monster trails faint wisps of that color, which (like
 * other effects) aren't hidden by the dark, so the player can tell where it
 * is.
 */
export class InDarkness implements Behavior {
	name: string;
	#creator: () => Behavior;
	#glowColor: number | undefined;
	#glow: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
	#behavior: Behavior | undefined;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			creator: () => Behavior;
			glowColor?: number;
		}
	) {
		this.name = name;
		this.#creator = config.creator;
		this.#glowColor = config.glowColor;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		MainEvents.emit(Events.MakeRoomDark);
		if (this.#glowColor !== undefined) {
			this.#glow = sprite.scene.add.particles(0, 0, "monster_explode1", {
				frame: [1, 2],
				follow: sprite,
				followOffset: { x: 0, y: -4 },
				lifespan: 1100,
				speed: { min: 8, max: 25 },
				scale: { start: 0.7, end: 0 },
				alpha: { start: 1, end: 0 },
				tint: this.#glowColor,
				blendMode: Phaser.BlendModes.ADD,
				frequency: 35,
			});
			this.#glow.setDepth(config.effectDepth);
		}
		this.#behavior = this.#creator();
		this.#behavior.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		this.cleanUp();
		this.#goToNextState(success);
	}

	update(): void {
		this.#behavior?.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		if (!this.#behavior) {
			return;
		}
		this.#behavior.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
		this.#glow?.destroy();
		this.#glow = undefined;
		MainEvents.emit(Events.MakeRoomLight);
	}
}

export class IsNearPlayer implements Behavior {
	name: string;
	#distance: number;

	constructor(name: string, distance: number) {
		this.name = name;
		this.#distance = distance;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		const player = getPlayerOrThrow();
		if (!isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const distance = Phaser.Math.Distance.BetweenPoints(
			sprite.body.center,
			player.body.center
		);
		goToNextState(distance <= this.#distance);
	}
}

export class Inverter implements Behavior {
	name: string;
	#creator: () => Behavior;
	#behavior: Behavior | undefined;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(name: string, creator: () => Behavior) {
		this.name = name;
		this.#creator = creator;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		this.#behavior = this.#creator();
		this.#startBehavior();
	}

	#startBehavior(): void {
		if (!this.#behavior) {
			throw new Error("Behavior was not set in Inverter startBehavior");
		}
		this.#behavior.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		if (!this.#behavior) {
			throw new Error("Behavior was not set in Inverter behaviorFinished");
		}
		this.#behavior.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
		this.#goToNextState(!success);
	}

	update(): void {
		this.#behavior?.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
	}
}

export class Rotate implements Behavior {
	name: string;
	#angle: number;

	constructor(name: string, angle: number) {
		this.name = name;
		this.#angle = angle;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		sprite.setRotation(Phaser.Math.DegToRad(this.#angle));
		goToNextState();
	}
}

/**
 * A leaf that runs a function and succeeds immediately.
 */
export class Do implements Behavior {
	name: string;
	#action: () => void;

	constructor(name: string, action: () => void) {
		this.name = name;
		this.#action = action;
	}

	init(
		_sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		this.#action();
		goToNextState();
	}
}

/**
 * A leaf that succeeds or fails immediately based on a function.
 *
 * Put this at the start of a Sequence to make the rest of the Sequence
 * conditional.
 */
export class Check implements Behavior {
	name: string;
	#condition: () => boolean;

	constructor(name: string, condition: () => boolean) {
		this.name = name;
		this.#condition = condition;
	}

	init(
		_sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		goToNextState(this.#condition());
	}
}

/**
 * A leaf that succeeds if the sprite could move toward the player for at
 * least `minDistance` without running into a wall or a hole, and fails
 * otherwise.
 *
 * This checks the whole hitbox at intervals along the path rather than a
 * single line, so wide sprites don't clip corners.
 */
export class HasClearPath implements Behavior {
	name: string;
	#minDistance: number = 80;
	#stepSize: number = 8;

	constructor(
		name: string,
		config?: {
			minDistance?: number;
		}
	) {
		this.name = name;
		this.#minDistance = config?.minDistance ?? this.#minDistance;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (!sprite.body || !isDynamicSprite(sprite)) {
			throw new Error("Could not update monster");
		}
		const player = getPlayerOrThrow();
		const direction = new Phaser.Math.Vector2(
			player.body.center.x - sprite.body.center.x,
			player.body.center.y - sprite.body.center.y
		).normalize();
		// Shrink the box slightly so that tiles the sprite is merely touching
		// (eg: a wall it is standing next to) do not count.
		const width = sprite.body.width - 4;
		const height = sprite.body.height - 4;
		const layers = ["Background", "Stuff"]
			.map((name) => TilemapLayer.get(name))
			.filter(
				(layer): layer is Phaser.Tilemaps.TilemapLayer => layer !== undefined
			);

		for (
			let distance = this.#stepSize;
			distance <= this.#minDistance;
			distance += this.#stepSize
		) {
			const x = sprite.body.center.x + direction.x * distance;
			const y = sprite.body.center.y + direction.y * distance;
			const isBlocked = layers.some((layer) =>
				layer
					.getTilesWithinWorldXY(x - width / 2, y - height / 2, width, height)
					.some((tile) => this.#isTileBlocking(sprite, tile))
			);
			if (isBlocked) {
				goToNextState(false);
				return;
			}
		}
		goToNextState(true);
	}

	#isTileBlocking(
		sprite: Phaser.GameObjects.Sprite,
		tile: Phaser.Tilemaps.Tile
	): boolean {
		if (tile.properties?.isHole && !sprite.data.get(DataKeys.Flying)) {
			return true;
		}
		if (!tile.collides) {
			return false;
		}
		return isEnemy(sprite) ? sprite.doesCollideWithTile(tile) : true;
	}
}

/**
 * A leaf that does nothing for a time and then succeeds.
 *
 * Unlike Idle, this does not stop the sprite or change its animation.
 */
export class Wait implements Behavior {
	name: string;
	#duration: number;
	#timer: Phaser.Time.TimerEvent | undefined;

	constructor(name: string, duration: number) {
		this.name = name;
		this.#duration = duration;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		this.#timer = sprite.scene.time.addEvent({
			delay: this.#duration,
			callback: () => {
				this.#timer = undefined;
				goToNextState();
			},
		});
	}

	cleanUp(): void {
		this.#timer?.remove();
		this.#timer = undefined;
	}
}

/**
 * A decorator that runs its child only the first time it is reached for a
 * given sprite. Every time after that it succeeds immediately.
 *
 * Since behavior trees create new nodes every time they loop, the memory is
 * stored on the sprite's data using `key`, which must be unique per sprite.
 */
export class Once implements Behavior {
	name: string;
	#key: string;
	#creator: () => Behavior;
	#behavior: Behavior | undefined;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			key: string;
			creator: () => Behavior;
		}
	) {
		this.name = name;
		this.#key = config.key;
		this.#creator = config.creator;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		const dataKey = `once-${this.#key}`;
		if (sprite.data.get(dataKey)) {
			goToNextState(true);
			return;
		}
		sprite.data.set(dataKey, true);
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		this.#behavior = this.#creator();
		this.#behavior.init(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	#behaviorFinished(success: boolean = true): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
		this.#goToNextState(success);
	}

	update(): void {
		this.#behavior?.update?.(
			this.#sprite,
			this.#behaviorFinished.bind(this),
			this.#enemyManager
		);
	}

	cleanUp(): void {
		this.#behavior?.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behavior = undefined;
	}
}

/**
 * A Selector that tries its children in a weighted random order: it runs the
 * first one picked and only moves on to the next if that one fails.
 *
 * If `avoidRepeatKey` is set, the child picked first last time will not be
 * picked first this time (unless it is the only choice). Since behavior trees
 * create new nodes every time they loop, the memory is stored on the sprite's
 * data using that key, which must be unique per sprite.
 */
export class RandomSelector implements Behavior {
	name: string;
	#choices: Array<{ weight?: number; creator: () => Behavior }>;
	#avoidRepeatKey: string | undefined;
	#selector: Selector | undefined;

	constructor(
		name: string,
		config: {
			choices: Array<{ weight?: number; creator: () => Behavior }>;
			avoidRepeatKey?: string;
		}
	) {
		this.name = name;
		this.#choices = config.choices;
		this.#avoidRepeatKey = config.avoidRepeatKey;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		const dataKey = this.#avoidRepeatKey
			? `random-selector-${this.#avoidRepeatKey}`
			: undefined;
		const previousIndex: number | undefined = dataKey
			? sprite.data.get(dataKey)
			: undefined;
		const order = this.#getWeightedOrder(previousIndex);
		if (dataKey && order.length > 0) {
			sprite.data.set(dataKey, order[0]);
		}

		this.#selector = new Selector(this.name, {
			creators: order.map((index) => this.#choices[index].creator),
		});
		this.#selector.init(sprite, goToNextState, enemyManager);
	}

	#getWeightedOrder(indexToAvoid: number | undefined): number[] {
		const remaining = this.#choices.map((_, index) => index);
		const order: number[] = [];
		while (remaining.length > 0) {
			const candidates =
				order.length === 0 && remaining.length > 1
					? remaining.filter((index) => index !== indexToAvoid)
					: remaining;
			const totalWeight = candidates.reduce(
				(total, index) => total + (this.#choices[index].weight ?? 1),
				0
			);
			let roll = Phaser.Math.FloatBetween(0, totalWeight);
			let picked = candidates[candidates.length - 1];
			for (const index of candidates) {
				roll -= this.#choices[index].weight ?? 1;
				if (roll <= 0) {
					picked = index;
					break;
				}
			}
			order.push(picked);
			remaining.splice(remaining.indexOf(picked), 1);
		}
		return order;
	}

	update(): void {
		this.#selector?.update();
	}

	cleanUp(): void {
		this.#selector?.cleanUp();
		this.#selector = undefined;
	}
}

/**
 * Runs all of its children at the same time. It finishes when every child has
 * finished, and succeeds only if every child succeeded.
 *
 * Be careful combining children that both move or animate the sprite.
 */
export class Parallel implements Behavior {
	name: string;
	#creators: Array<() => Behavior>;
	#behaviors: Array<Behavior | undefined> = [];
	#remaining: number = 0;
	#allSucceeded = true;
	#isFinished = false;
	#goToNextState: BehaviorCompleteCallback;
	#sprite: Phaser.GameObjects.Sprite;
	#enemyManager: EnemyManager;

	constructor(
		name: string,
		config: {
			creators: Array<() => Behavior>;
		}
	) {
		this.name = name;
		this.#creators = config.creators;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback,
		enemyManager: EnemyManager
	): void {
		this.#sprite = sprite;
		this.#enemyManager = enemyManager;
		this.#goToNextState = goToNextState;
		this.#behaviors = this.#creators.map((creator) => creator());
		this.#remaining = this.#behaviors.length;
		if (this.#remaining === 0) {
			this.#isFinished = true;
			goToNextState(true);
			return;
		}
		// Copy the list since children that finish immediately are removed.
		[...this.#behaviors].forEach((behavior, index) => {
			behavior?.init(
				this.#sprite,
				this.#childFinished.bind(this, index),
				this.#enemyManager
			);
		});
	}

	#childFinished(index: number, success: boolean = true): void {
		const behavior = this.#behaviors[index];
		if (!behavior || this.#isFinished) {
			return;
		}
		behavior.cleanUp?.(this.#sprite, this.#enemyManager);
		this.#behaviors[index] = undefined;
		this.#remaining -= 1;
		if (!success) {
			this.#allSucceeded = false;
		}
		if (this.#remaining === 0) {
			this.#isFinished = true;
			this.#goToNextState(this.#allSucceeded);
		}
	}

	update(): void {
		this.#behaviors.forEach((behavior, index) => {
			behavior?.update?.(
				this.#sprite,
				this.#childFinished.bind(this, index),
				this.#enemyManager
			);
		});
	}

	cleanUp(): void {
		this.#behaviors.forEach((behavior) =>
			behavior?.cleanUp?.(this.#sprite, this.#enemyManager)
		);
		this.#behaviors = [];
		this.#isFinished = true;
	}
}
