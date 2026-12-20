import { DataKeys } from "../lib/shared";
import { isTileWithPropertiesObject } from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	RandomlyWalk,
	DiveBomb,
	StormStrike,
	LightningBolt,
	Telegraph,
	Tired,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	cycle,
	loop,
	once,
	seq,
	tree,
} from "../lib/behaviorTree";
import { BaseMonster } from "./BaseMonster";

const stormColor = 0xfff27a;

export class CloudBoss extends BaseMonster {
	hitPoints: number = 60;
	primaryColor = 0xe38d2f;
	isBoss = true;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 9);

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
		this.data.set(DataKeys.Pushable, false);
		this.data.set(DataKeys.Flying, true);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 9,
				end: 11,
			}),
			frameRate: 8,
			repeat: 8,
		});

		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 9,
				end: 11,
			}),
			frameRate: 8,
			repeat: -1,
		});
		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 21,
				end: 23,
			}),
			frameRate: 8,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 33,
				end: 35,
			}),
			frameRate: 8,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 45,
				end: 47,
			}),
			frameRate: 8,
			repeat: -1,
		});
	}

	doesCollideWithTile(
		tile: Phaser.Tilemaps.Tile | Phaser.Types.Physics.Arcade.GameObjectWithBody
	): boolean {
		if (!isTileWithPropertiesObject(tile)) {
			return true;
		}
		if (tile.properties.isSky) {
			return false;
		}
		return true;
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				once(
					"intro",
					seq(act(WaitForActive, { invulnerable: true }), act(Roar))
				),
				this.#createPhaseOneCycle()
			)
		);
	}

	#createPhaseOneCycle(): Creator {
		return seq(
			act(RandomlyWalk, {
				speed: 30,
				minWalkTime: 1000,
				maxWalkTime: 2000,
			}),
			cycle(
				this.#createDiveBombs(),
				this.#createStormStrike(),
				this.#createLightningVolley()
			)
		);
	}

	#createDiveBombs(): Creator {
		const dive = act(DiveBomb, { color: stormColor, postAttackTime: 400 });
		return seq(
			dive,
			dive,
			dive,
			act(Tired, { duration: 1500, pushable: false, statusIcon: 0 })
		);
	}

	// The whole area the player is standing in is struck, so the only way to
	// avoid it is to dash across a hole to another one.
	#createStormStrike(): Creator {
		return seq(
			act(Telegraph, {
				duration: 900,
				squash: -0.2,
				shake: 1,
				charge: stormColor,
				sound: "ice-charge",
			}),
			act(StormStrike, { warnTime: 1300, color: stormColor }),
			act(Tired, { duration: 1600, pushable: false, statusIcon: 0 })
		);
	}

	// The last bolt is big enough that it's easiest to dash away from it.
	#createLightningVolley(): Creator {
		return seq(
			act(Telegraph, {
				duration: 600,
				squash: -0.2,
				charge: stormColor,
			}),
			act(LightningBolt, { radius: 18, warnTime: 800, color: stormColor }),
			act(LightningBolt, { radius: 18, warnTime: 800, color: stormColor }),
			act(LightningBolt, { radius: 40, warnTime: 700, color: stormColor }),
			act(Tired, { duration: 1300 })
		);
	}
}
