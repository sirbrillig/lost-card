import { Idle } from "../lib/behaviors";
import {
	DataKeys,
	SpriteDirection,
	SpriteUp,
	SpriteDown,
	SpriteLeft,
	SpriteRight,
	isDynamicSprite,
	invertSpriteDirection,
} from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import { BaseMonster } from "./BaseMonster";
import { Behavior, BehaviorCompleteCallback } from "../lib/Behavior";

class EvilFogMove implements Behavior {
	name: string;
	#speed: number;
	#moveUpDown: boolean;
	#initialDirection: SpriteDirection;
	#done = false;

	constructor(
		name: string,
		options: {
			speed: number;
			moveUpDown: boolean;
			initialDirection: SpriteDirection;
		}
	) {
		this.name = name;
		this.#speed = options.speed;
		this.#moveUpDown = options.moveUpDown;
		this.#initialDirection = options.initialDirection;
	}

	#isOnAxis(dir: SpriteDirection): boolean {
		return this.#moveUpDown
			? dir === SpriteUp || dir === SpriteDown
			: dir === SpriteLeft || dir === SpriteRight;
	}

	init(
		sprite: Phaser.GameObjects.Sprite,
		_goToNextState: BehaviorCompleteCallback
	): void {
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}
		this.#done = false;

		const prevDir: SpriteDirection | undefined =
			sprite.data.get("fogDirection");
		let dir: SpriteDirection;

		if (prevDir === undefined && this.#isOnAxis(this.#initialDirection)) {
			dir = this.#initialDirection;
		} else if (prevDir === undefined) {
			dir = this.#moveUpDown
				? Phaser.Math.Between(0, 1) === 1
					? SpriteUp
					: SpriteDown
				: Phaser.Math.Between(0, 1) === 1
					? SpriteLeft
					: SpriteRight;
		} else {
			dir = invertSpriteDirection(prevDir);
		}

		sprite.data.set("fogDirection", dir);

		switch (dir) {
			case SpriteUp:
				sprite.anims.play("up", true);
				sprite.body.setVelocityY(-this.#speed);
				break;
			case SpriteDown:
				sprite.anims.play("down", true);
				sprite.body.setVelocityY(this.#speed);
				break;
			case SpriteLeft:
				sprite.anims.play("left", true);
				sprite.body.setVelocityX(-this.#speed);
				break;
			case SpriteRight:
				sprite.anims.play("right", true);
				sprite.body.setVelocityX(this.#speed);
				break;
		}
	}

	update(
		sprite: Phaser.GameObjects.Sprite,
		goToNextState: BehaviorCompleteCallback
	): void {
		if (this.#done) return;
		if (!isDynamicSprite(sprite)) {
			throw new Error("invalid sprite");
		}

		const dir: SpriteDirection = sprite.data.get("fogDirection");
		let blocked = false;
		switch (dir) {
			case SpriteLeft:
				blocked = sprite.body.blocked.left;
				break;
			case SpriteRight:
				blocked = sprite.body.blocked.right;
				break;
			case SpriteUp:
				blocked = sprite.body.blocked.up;
				break;
			case SpriteDown:
				blocked = sprite.body.blocked.down;
				break;
		}

		if (blocked) {
			this.#done = true;
			sprite.body.setVelocity(0);
			goToNextState();
		}
	}
}

type AllStates = "move" | "pause";

const fogTint = 0xb8a0d8;
const fogGlowColor = 0x5a3580;
const fogSwirlFrames = [6, 7, 8];

// Smaller puffs that drift around the main body to make the fog look like a
// shifting cloud rather than a single shape.
const satellitePuffs = [
	{ radius: 7, phase: 0, scale: 0.6, alpha: 0.6, spin: -1 },
	{ radius: 6, phase: Math.PI, scale: 0.5, alpha: 0.5, spin: 1 },
];

export class EvilFog extends BaseMonster {
	speed: number = 40;
	pauseDuration: number = 2000;
	moveUpDown: boolean = false;
	primaryColor = fogGlowColor;
	#puffs: Phaser.GameObjects.Sprite[] = [];

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "cloud-power", fogSwirlFrames[0]);
		this.data.set(DataKeys.Pushable, false);
		this.data.set(DataKeys.Freezable, false);
		this.data.set(DataKeys.Flying, true);

		this.#styleFogPuff(this, { alpha: 0.85, spin: 1 });
		this.#puffs = satellitePuffs.map((puff) => {
			const sprite = scene.add.sprite(x, y, "cloud-power", fogSwirlFrames[0]);
			sprite.setDepth(this.depth - 1);
			sprite.setScale(puff.scale);
			this.#styleFogPuff(sprite, { alpha: puff.alpha, spin: puff.spin });
			return sprite;
		});
		this.once(Phaser.GameObjects.Events.DESTROY, () => {
			this.#puffs.forEach((puff) => puff.destroy());
			this.#puffs = [];
		});
	}

	#styleFogPuff(
		sprite: Phaser.GameObjects.Sprite,
		{ alpha, spin }: { alpha: number; spin: number }
	): void {
		if (!sprite.anims.exists("swirl")) {
			sprite.anims.create({
				key: "swirl",
				frames: sprite.anims.generateFrameNumbers("cloud-power", {
					frames: fogSwirlFrames,
				}),
				frameRate: 6,
				repeat: -1,
				yoyo: true,
			});
		}
		sprite.anims.play({
			key: "swirl",
			startFrame: Phaser.Math.Between(0, fogSwirlFrames.length - 1),
		});
		sprite.setTint(fogTint);
		sprite.setAlpha(alpha);
		sprite.postFX?.addGlow(fogGlowColor, 2, 0, false, 0.1, 8);
		this.scene.tweens.add({
			targets: sprite,
			angle: 360 * spin,
			duration: Phaser.Math.Between(3500, 5000),
			repeat: -1,
		});
	}

	preUpdate(time: number, delta: number): void {
		super.preUpdate(time, delta);
		this.#puffs.forEach((puff, index) => {
			const { radius, phase } = satellitePuffs[index];
			const orbit = time / 700 + phase;
			puff.setPosition(
				this.x + Math.cos(orbit) * radius,
				this.y + Math.sin(orbit) * radius * 0.6
			);
			puff.setVisible(this.visible);
		});
	}

	initHitbox(): void {
		// Larger than most monsters since the fog is a wide cloud, but no taller
		// than a tile so it can slide along walls without catching on corners.
		this.setSize(15, 15);
	}

	isHittable(): boolean {
		return false;
	}

	getInitialState(): AllStates {
		return "move";
	}

	initSprites() {
		// The fog looks the same in every direction, but the move and pause
		// behaviors play these animations by name.
		for (const key of ["down", "right", "left", "up", "idle"]) {
			this.anims.create({
				key,
				frames: this.anims.generateFrameNumbers("cloud-power", {
					frames: fogSwirlFrames,
				}),
				frameRate: 6,
				repeat: -1,
				yoyo: true,
			});
		}
	}

	constructNewBehaviorFor(state: string) {
		switch (state) {
			case "move":
				this.nextState = "pause";
				return new EvilFogMove("move", {
					speed: this.speed,
					moveUpDown: this.moveUpDown,
					initialDirection: this.facing,
				});
			case "pause":
				this.nextState = "move";
				return new Idle("pause", "idle", this.pauseDuration);
		}
	}
}
