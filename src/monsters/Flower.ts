import { WaitForActive, Poof, Telegraph } from "../lib/behaviors";
import { DataKeys } from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import { BaseMonster } from "./BaseMonster";

type AllStates = "wait" | "swell" | "burst";

export class Flower extends BaseMonster {
	awareDistance: number = 60;
	hitPoints = 10;
	primaryColor = 0x34c24c;
	#confuseTime: number | undefined;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number,
		options?: {
			hitPoints?: number;
			// How long the spores confuse the player (in ms).
			confuseTime?: number;
		}
	) {
		super(scene, enemyManager, x, y, "monsters2", 48);
		this.data.set(DataKeys.Pushable, false);
		this.hitPoints = options?.hitPoints ?? this.hitPoints;
		this.#confuseTime = options?.confuseTime;
	}

	getInitialState(): AllStates {
		return "wait";
	}

	initSprites() {
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 48,
				end: 50,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 60,
				end: 62,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 72,
				end: 74,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 84,
				end: 86,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
	}

	constructNewBehaviorFor(state: string) {
		switch (state) {
			case "wait":
				this.nextState = "swell";
				return new WaitForActive(state, {
					distance: this.awareDistance,
				});
			case "swell":
				// Shake and flash first so the player has time to back away or cut
				// the flower down.
				this.nextState = "burst";
				return new Telegraph(state, {
					duration: 700,
					shake: 1,
					flashColor: 0xd9a0ff,
				});
			case "burst":
				this.nextState = "wait";
				return new Poof(state, { confuseTime: this.#confuseTime });
		}
	}
}
