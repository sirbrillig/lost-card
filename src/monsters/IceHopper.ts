import { Idle, Leap } from "../lib/behaviors";
import { act, fresh, loop, tree, withAim } from "../lib/behaviorTree";
import { EnemyManager } from "../lib/EnemyManager";
import { BaseMonster } from "./BaseMonster";

export class IceHopper extends BaseMonster {
	hitPoints: number = 10;
	primaryColor: number = 0x39b7e0;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "monsters2", 57);
	}

	initSprites() {
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 57,
				end: 59,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 69,
				end: 71,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 81,
				end: 83,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("monsters2", {
				start: 93,
				end: 95,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	getInitialState() {
		return "main";
	}

	doesCollideWithTile() {
		return false;
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				// FIXME: set idle animation based on direction of player
				fresh(() => act(Idle, "down", Phaser.Math.Between(800, 1200))),
				// Each hop is a different length.
				fresh(() =>
					withAim(
						{ isHidden: true, maxLength: Phaser.Math.Between(40, 70) },
						(target) => act(Leap, { targetPosition: target })
					)
				)
			)
		);
	}
}
