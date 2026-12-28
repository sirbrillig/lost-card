import { WaitForActive, DashTowardPlayer } from "../lib/behaviors";
import { act, loop, tree, withAim } from "../lib/behaviorTree";
import { EnemyManager } from "../lib/EnemyManager";
import { BaseMonster } from "./BaseMonster";

export class Snakey extends BaseMonster {
	awareDistance: number = 80;
	speed: number = 120;
	hitPoints = 10;
	primaryColor = 0x097325;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "monsters2", 6);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 6,
				end: 8,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 18,
				end: 20,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 30,
				end: 32,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 42,
				end: 44,
			}),
			frameRate: 10,
			repeat: -1,
			yoyo: true,
		});
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				act(WaitForActive, { distance: this.awareDistance }),
				withAim({ color: this.primaryColor }, (target) =>
					act(DashTowardPlayer, { targetPosition: target, speed: this.speed })
				)
			)
		);
	}
}
