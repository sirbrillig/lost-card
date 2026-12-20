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
	check,
	cycle,
	loop,
	once,
	random,
	sel,
	seq,
	tree,
	wait,
} from "../lib/behaviorTree";
import { BaseMonster } from "./BaseMonster";

const stormColor = 0xfff27a;

export class CloudBoss extends BaseMonster {
	hitPoints: number = 100;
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
				sel(
					seq(
						check(() => this.getHealthRatio() <= 0.5),
						once("enrage", this.#createEnrage()),
						this.#createPhaseTwoCycle()
					),
					this.#createPhaseOneCycle()
				)
			)
		);
	}

	/**
	 * Attacks happen in a fixed order so the player can learn them.
	 */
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

	/**
	 * At half health the boss roars and calls down the eye of the storm.
	 */
	#createEnrage(): Creator {
		return seq(
			act(Roar),
			// The roar stuns the player so give them a moment to get moving.
			wait(400),
			this.#createEyeOfTheStorm()
		);
	}

	/**
	 * Phase two has short walks and harder versions of the attacks picked at
	 * random (never the same one twice in a row).
	 */
	#createPhaseTwoCycle(): Creator {
		return seq(
			act(RandomlyWalk, {
				speed: 40,
				minWalkTime: 500,
				maxWalkTime: 1000,
			}),
			random(
				{ avoidRepeatKey: "cloud-phase-two-attack" },
				// The eye of the storm is long so it shouldn't come up too often.
				{ weight: 1, creator: this.#createEyeOfTheStorm() },
				{
					weight: 2,
					creator: this.#createDiveBombs({
						trackSpeed: 150,
						lockTime: 400,
						postAttackTime: 200,
					}),
				},
				{ weight: 2, creator: this.#createChasingStorm() },
				{ weight: 2, creator: this.#createLightningVolley(5, 650) }
			)
		);
	}

	#createDiveBombs(options?: {
		trackSpeed?: number;
		lockTime?: number;
		postAttackTime?: number;
	}): Creator {
		const dive = act(DiveBomb, {
			color: stormColor,
			trackSpeed: options?.trackSpeed,
			lockTime: options?.lockTime,
			postAttackTime: options?.postAttackTime ?? 400,
		});
		return seq(
			dive,
			dive,
			dive,
			act(Tired, { duration: 1500, pushable: false, statusIcon: 0 })
		);
	}

	#createStormCharge(): Creator {
		return act(Telegraph, {
			duration: 900,
			squash: -0.2,
			shake: 1,
			charge: stormColor,
			sound: "ice-charge",
		});
	}

	// The whole area the player is standing in is struck, so the only way to
	// avoid it is to dash across a hole to another one.
	#createStormStrike(): Creator {
		return seq(
			this.#createStormCharge(),
			act(StormStrike, { warnTime: 1300, color: stormColor }),
			act(Tired, { duration: 1600, pushable: false, statusIcon: 0 })
		);
	}

	// The storm follows the player into the area they escaped to, so they
	// have to dash twice.
	#createChasingStorm(): Creator {
		return seq(
			this.#createStormCharge(),
			act(StormStrike, { warnTime: 1300, color: stormColor }),
			act(StormStrike, { warnTime: 1100, color: stormColor }),
			act(Tired, { duration: 1600, pushable: false, statusIcon: 0 })
		);
	}

	// Everywhere but one area next to the player is struck, three times in a
	// row.
	#createEyeOfTheStorm(): Creator {
		const strike = act(StormStrike, {
			warnTime: 1900,
			color: stormColor,
			spareOneArea: true,
		});
		return seq(
			act(Telegraph, {
				duration: 1000,
				squash: -0.2,
				shake: 2,
				charge: stormColor,
				sound: "ice-charge",
			}),
			strike,
			strike,
			strike,
			act(Tired, { duration: 2000, pushable: false, statusIcon: 0 })
		);
	}

	// The last bolt is big enough that it's easiest to dash away from it.
	#createLightningVolley(count = 3, warnTime = 800): Creator {
		const bolts = Array.from({ length: count - 1 }, () =>
			act(LightningBolt, { radius: 18, warnTime, color: stormColor })
		);
		return seq(
			act(Telegraph, {
				duration: 600,
				squash: -0.2,
				charge: stormColor,
			}),
			...bolts,
			act(LightningBolt, {
				radius: 40,
				warnTime: warnTime - 100,
				color: stormColor,
			}),
			act(Tired, { duration: 1300 })
		);
	}
}
