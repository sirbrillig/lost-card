import { DataKeys } from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	RandomlyWalk,
	RangedFireBall,
	FireBallRing,
	Leap,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	cycle,
	loop,
	once,
	run,
	seq,
	tree,
} from "../lib/behaviorTree";
import { BaseMonster } from "./BaseMonster";

export class FireBoss extends BaseMonster {
	hitPoints: number = 80;
	primaryColor = 0xb80000;
	isBoss = true;
	// Where to leap back to after leaping at the player. Leap keeps a reference
	// to this so it is updated in place.
	#homePosition = { x: 0, y: 0 };

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 69);

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
		this.data.set(DataKeys.EnemyTouchDamage, 1);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 57,
				end: 59,
			}),
			frameRate: 10,
			repeat: 8,
		});

		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 69,
				end: 71,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 81,
				end: 83,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 93,
				end: 95,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 57,
				end: 59,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	constructNewBehaviorFor(state: string) {
		return tree(
			state,
			loop(
				once(
					"intro",
					seq(act(WaitForActive, { invulnerable: true }), act(Roar))
				),
				act(RandomlyWalk, { speed: 60, minWalkTime: 2000, maxWalkTime: 5000 }),
				cycle(
					this.#createVolley(),
					this.#createVolley(),
					this.#createVolley(),
					this.#createLeapAttack()
				)
			)
		);
	}

	#createVolley(): Creator {
		return () =>
			new RangedFireBall("volley", {
				speed: this.hitPoints < 5 ? 200 : 180,
				postAttackTime: 350,
				count: 5,
			});
	}

	/**
	 * Leap onto the player, blast a ring of fire, then leap back home.
	 */
	#createLeapAttack(): Creator {
		return seq(
			run(() => {
				this.#homePosition.x = this.x;
				this.#homePosition.y = this.y;
				this.data.set(DataKeys.EnemyTouchDamage, 2);
			}),
			act(Leap, { shakeOnLand: true }),
			act(FireBallRing, { speed: 70, postAttackTime: 2400, count: 14 }),
			act(Leap, { targetPosition: this.#homePosition, shakeOnLand: true }),
			run(() => {
				this.data.set(DataKeys.EnemyTouchDamage, 1);
			})
		);
	}
}
