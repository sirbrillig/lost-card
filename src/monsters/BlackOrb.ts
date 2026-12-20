import { Nothing } from "../lib/behaviors";
import { DataKeys } from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import { BaseMonster } from "./BaseMonster";

type AllStates = "wait1" | "wait2";

export class BlackOrb extends BaseMonster {
	hitPoints = 1;
	primaryColor = 0x797b7b;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "final-boss-atlas", "summonIdle-0.png");
		this.setSize(this.width * 0.8, this.height * 0.8);
		// Orbs float, so they shouldn't fall into holes.
		this.data.set(DataKeys.Flying, true);
	}

	getInitialState(): AllStates {
		return "wait1";
	}

	initSprites() {
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "summonIdle-",
				suffix: ".png",
				end: 3,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "summonIdle-",
				suffix: ".png",
				end: 3,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "summonIdle-",
				suffix: ".png",
				end: 3,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNames("final-boss-atlas", {
				prefix: "summonIdle-",
				suffix: ".png",
				end: 3,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	doesCollideWithTile() {
		return false;
	}

	constructNewBehaviorFor(state: string) {
		switch (state) {
			case "wait1":
				this.nextState = "wait2";
				return new Nothing(state, "down", 1000);
			case "wait2":
				this.nextState = "wait1";
				return new Nothing(state, "down", 1000);
		}
	}
}
