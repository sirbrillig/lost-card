import { DataKeys, hasXandY } from "../lib/shared";
import { getMap } from "../lib/components";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	RandomlyWalk,
	SlashTowardPlayer,
	RandomTeleport,
	Idle,
	FireWall,
	Leap,
	FollowPlayer,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	dark,
	loop,
	once,
	run,
	seq,
	tree,
} from "../lib/behaviorTree";
import { BaseMonster } from "./BaseMonster";

export class SpiritBoss extends BaseMonster {
	hitPoints: number = 80;
	primaryColor = 0x23a487;
	isBoss = true;
	// Where to leap back to after leaping to the alcove. Leap keeps a reference
	// to this so it is updated in place.
	#homePosition = { x: 0, y: 0 };
	#isInAlcove = false;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 3);

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 3,
				end: 5,
			}),
			frameRate: 10,
			repeat: 8,
		});

		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 15,
				end: 17,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 27,
				end: 29,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "up",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 39,
				end: 41,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "down",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 3,
				end: 5,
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
				act(RandomlyWalk, { speed: 60, minWalkTime: 1000, maxWalkTime: 4000 }),
				this.#createFireWalls(),
				act(Idle, "down", 1500),
				this.#createAmbush(),
				act(Idle, "down", 3200)
			)
		);
	}

	/**
	 * Leap into the alcove at the top of the room, out of reach, and send walls
	 * of flame across the whole room. The player can only get through them
	 * with the spirit card.
	 */
	#createFireWalls(): Creator {
		return seq(
			run(() => {
				this.#homePosition.x = this.x;
				this.#homePosition.y = this.y;
				this.#isInAlcove = true;
			}),
			act(Leap, { targetPosition: this.#getJumpTarget() }),
			act(FireWall, {
				postAttackTime: 1000,
				direction: "right",
				colorTint: this.primaryColor,
			}),
			act(FireWall, {
				postAttackTime: 6000,
				direction: "left",
				colorTint: this.primaryColor,
			}),
			run(() => {
				this.#isInAlcove = false;
			}),
			act(Leap, { targetPosition: this.#homePosition })
		);
	}

	/**
	 * In the dark, teleport somewhere, creep up on the player, and slash.
	 */
	#createAmbush(): Creator {
		return dark(
			act(RandomTeleport),
			act(FollowPlayer, { stopWhenCloseDistance: 35, speed: 20 }),
			act(Idle, "down", 2200),
			act(SlashTowardPlayer, 140),
			act(SlashTowardPlayer, 140),
			act(Idle, "down", 600),
			act(SlashTowardPlayer, 140)
		);
	}

	#getJumpTarget(): { x: number; y: number } {
		const jumpTarget = getMap().findObject(
			"MetaObjects",
			(obj) => obj.name === "SKJumpTarget"
		);
		if (!jumpTarget || !hasXandY(jumpTarget)) {
			throw new Error("cannot find jump target");
		}
		return { x: jumpTarget.x, y: jumpTarget.y };
	}

	isHittable(): boolean {
		return !this.#isInAlcove;
	}
}
