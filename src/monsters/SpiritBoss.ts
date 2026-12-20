import { DataKeys, hasXandY } from "../lib/shared";
import { getMap } from "../lib/components";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	RandomlyWalk,
	SlashTowardPlayer,
	RandomTeleport,
	FireWall,
	Leap,
	FollowPlayer,
	DashTowardPlayer,
	Telegraph,
	Tired,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	cycle,
	dark,
	loop,
	once,
	run,
	sel,
	seq,
	tree,
} from "../lib/behaviorTree";
import { BaseMonster } from "./BaseMonster";

// A pale version of the boss's color that stands out in the dark.
const spiritColor = 0x9ff5dc;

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
				this.#createPhaseOneCycle()
			)
		);
	}

	/**
	 * Attacks happen in a fixed order so the player can learn them.
	 */
	#createPhaseOneCycle(): Creator {
		return seq(
			act(RandomlyWalk, { speed: 60, minWalkTime: 1000, maxWalkTime: 2500 }),
			cycle(
				this.#createFireWalls(),
				this.#createSpectralDash(),
				this.#createAmbush()
			)
		);
	}

	/**
	 * Leap into the alcove at the top of the room, out of reach, and send walls
	 * of flame across the whole room. The player can only get through them
	 * with the spirit card. Markers show where each wall will come from, and
	 * the second follows the first closely enough that one spirit card covers
	 * both for a player standing near the middle.
	 *
	 * The boss leaps back while the walls are still crossing and lands worn
	 * out, so a player who is still a spirit can hit it.
	 */
	#createFireWalls(): Creator {
		const wall = (direction: "left" | "right", postAttackTime: number) =>
			act(FireWall, {
				postAttackTime,
				direction,
				colorTint: this.primaryColor,
				telegraphTime: 900,
			});
		return seq(
			run(() => {
				this.#homePosition.x = this.x;
				this.#homePosition.y = this.y;
				this.#isInAlcove = true;
			}),
			act(Leap, { targetPosition: this.#getJumpTarget() }),
			wall("right", 100),
			wall("left", 1800),
			run(() => {
				this.#isInAlcove = false;
			}),
			act(Leap, { targetPosition: this.#homePosition, shakeOnLand: true }),
			act(Tired, { duration: 1500, pushable: false, statusIcon: 0 })
		);
	}

	/**
	 * Fade into a ghost and dash through the player three times, crouching
	 * briefly before each so the player can sidestep (or use the spirit card).
	 * Afterward the boss is solid again and needs to rest.
	 */
	#createSpectralDash(): Creator {
		const dash = (crouchTime: number) =>
			seq(
				act(Telegraph, {
					duration: crouchTime,
					squash: 0.2,
					flashColor: this.primaryColor,
				}),
				// Keep going past the player. (Not `stopOnWall`, which fails when
				// it doesn't hit a wall.)
				act(DashTowardPlayer, {
					speed: 220,
					postAttackTime: 700,
					doNotStop: true,
				})
			);
		return seq(
			act(Telegraph, {
				duration: 700,
				shake: 1,
				flashColor: 0xffffff,
				sound: "holy",
			}),
			run(() => this.setAlpha(0.5)),
			// Always become solid again, even if a dash fails.
			sel(
				seq(dash(500), dash(400), dash(400)),
				run(() => undefined)
			),
			run(() => this.setAlpha(1)),
			act(Tired, { duration: 1300, pushable: false })
		);
	}

	/**
	 * In the dark, three times: teleport somewhere, creep up on the player, and
	 * slash. When the lights come back the boss is worn out.
	 *
	 * The player can only see a little way in the dark, so the boss trails
	 * glowing wisps and gathers a burst of light before slashing.
	 */
	#createAmbush(): Creator {
		// Vanish, creep up on the player from somewhere else, then charge up and
		// slash. Teleporting first means the boss always has to creep in again
		// rather than slashing again from right where the last slash ended.
		const stalk = () =>
			seq(
				act(RandomTeleport, {
					postTeleportDelay: 400,
					minDistanceFromPlayer: 90,
				}),
				act(FollowPlayer, {
					stopWhenCloseDistance: 35,
					speed: 20,
					followTime: 2500,
				}),
				act(Telegraph, {
					duration: 1000,
					shake: 1,
					charge: spiritColor,
					sound: "ice-charge",
				}),
				act(SlashTowardPlayer, 140)
			);
		return seq(
			act(Telegraph, { duration: 800, flashColor: this.primaryColor }),
			dark({ glowColor: spiritColor }, stalk(), stalk(), stalk()),
			act(Tired, { duration: 2000, pushable: false, statusIcon: 0 })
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
