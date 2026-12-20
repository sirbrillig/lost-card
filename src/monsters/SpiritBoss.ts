import { DataKeys, hasXandY, isTileWithPropertiesObject } from "../lib/shared";
import { getActiveRoom, getMap, getPlayerOrThrow } from "../lib/components";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	RandomlyWalk,
	SlashTowardPlayer,
	RandomTeleport,
	FireWall,
	SpiritOrbRing,
	Leap,
	FollowPlayer,
	DashTowardPlayer,
	Telegraph,
	Tired,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	cycle,
	dark,
	loop,
	once,
	parallel,
	random,
	run,
	sel,
	seq,
	tree,
	wait,
} from "../lib/behaviorTree";
import { BaseMonster } from "./BaseMonster";

// A pale version of the boss's color that stands out in the dark.
const spiritColor = 0x9ff5dc;

// The rows of the room (counting from the top) that a gap in a flame wall can
// be in: the open floor below the alcove.
const firstFloorRow = 4;
const lastFloorRow = 12;
const gapSize = 3;

// How far past the player a spectral dash tries to go.
const dashOvershoot = 50;

export class SpiritBoss extends BaseMonster {
	hitPoints: number = 110;
	primaryColor = 0x23a487;
	isBoss = true;
	// Where to leap back to after leaping to the alcove. Leap keeps a reference
	// to this so it is updated in place.
	#homePosition = { x: 0, y: 0 };
	#isInAlcove = false;
	// While dashing as a ghost the boss passes through the walls inside the
	// room (but not its outer walls).
	#isPhasing = false;
	// The first row of the last gap in a flame wall, so the next gap can be
	// somewhere else.
	#previousGapStart: number | undefined;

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
			act(RandomlyWalk, { speed: 60, minWalkTime: 1000, maxWalkTime: 2500 }),
			cycle(
				this.#createFireWalls(),
				this.#createSpectralDash(),
				this.#createAmbush()
			)
		);
	}

	/**
	 * At half health the boss roars and runs the wall gauntlet.
	 */
	#createEnrage(): Creator {
		return seq(
			act(Roar),
			// The roar stuns the player so give them a moment to get moving.
			wait(400),
			this.#createWallGauntlet()
		);
	}

	/**
	 * Phase two has short walks and harder versions of the attacks picked at
	 * random (never the same one twice in a row).
	 */
	#createPhaseTwoCycle(): Creator {
		return seq(
			act(RandomlyWalk, { speed: 70, minWalkTime: 600, maxWalkTime: 1200 }),
			random(
				{ avoidRepeatKey: "spirit-phase-two-attack" },
				// The gauntlet is long so it shouldn't come up too often.
				{ weight: 1, creator: this.#createWallGauntlet() },
				{ weight: 2, creator: this.#createSpectralDash(4, 240, 300) },
				{ weight: 2, creator: this.#createBlinkAmbush() },
				{ weight: 3, creator: this.#createSoulBurst() }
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
		return this.#createAlcoveAttack(
			seq(this.#createWall("right", 100), this.#createWall("left", 1800)),
			1500
		);
	}

	/**
	 * Like the flame walls but longer: a pair of solid walls, then two with
	 * gaps, then another solid pair. The solid pairs are too far apart for one
	 * spirit card to cover both, so the player has to dodge through the gaps
	 * rather than spend it, or it won't be ready for the second pair.
	 */
	#createWallGauntlet(): Creator {
		return this.#createAlcoveAttack(
			seq(
				parallel(
					this.#createWall("right"),
					seq(wait(1000), this.#createWall("left")),
					seq(wait(4500), this.#createWall("right", 0, true)),
					seq(wait(6000), this.#createWall("left", 0, true)),
					seq(wait(9000), this.#createWall("right")),
					seq(wait(10000), this.#createWall("left"))
				),
				wait(1800)
			),
			1800
		);
	}

	/**
	 * Leap into the alcove (where the boss can't be hit) for an attack, then
	 * leap back worn out.
	 */
	#createAlcoveAttack(attack: Creator, restTime: number): Creator {
		return seq(
			run(() => {
				this.#homePosition.x = this.x;
				this.#homePosition.y = this.y;
				this.#isInAlcove = true;
			}),
			act(Leap, { targetPosition: this.#getJumpTarget() }),
			attack,
			run(() => {
				this.#isInAlcove = false;
			}),
			act(Leap, { targetPosition: this.#homePosition, shakeOnLand: true }),
			act(Tired, { duration: restTime, pushable: false, statusIcon: 0 })
		);
	}

	#createWall(
		direction: "left" | "right",
		postAttackTime = 0,
		hasGap = false
	): Creator {
		return act(FireWall, {
			postAttackTime,
			direction,
			colorTint: this.primaryColor,
			telegraphTime: 900,
			gapRows: hasGap ? () => this.#getRandomGap() : undefined,
		});
	}

	/**
	 * A random gap that doesn't overlap the previous one, so the player can't
	 * stay in the same place for consecutive walls.
	 */
	#getRandomGap(): number[] {
		const starts = Array.from(
			{ length: lastFloorRow - gapSize - firstFloorRow + 2 },
			(_, i) => firstFloorRow + i
		).filter(
			(start) =>
				this.#previousGapStart === undefined ||
				Math.abs(start - this.#previousGapStart) >= gapSize
		);
		const start = Phaser.Utils.Array.GetRandom(starts);
		this.#previousGapStart = start;
		return Array.from({ length: gapSize }, (_, i) => start + i);
	}

	/**
	 * Fade into a ghost and dash through the player `count` times, crouching
	 * briefly before each so the player can sidestep (or use the spirit card).
	 * As a ghost it passes through the walls inside the room, so the player
	 * can't hide behind them.
	 * The first crouch is a little longer. Afterward the boss is solid again
	 * and needs to rest.
	 */
	#createSpectralDash(count = 3, speed = 220, crouchTime = 400): Creator {
		const dash = (crouch: number) =>
			seq(
				act(Telegraph, {
					duration: crouch,
					squash: 0.2,
					flashColor: this.primaryColor,
				}),
				// Dash through the player (and any walls in the way) to an open spot
				// on the other side.
				act(DashTowardPlayer, {
					speed,
					postAttackTime: 1500,
					finishOnArrival: true,
					targetPosition: () => this.#getDashTarget(),
				})
			);
		return seq(
			act(Telegraph, {
				duration: 700,
				shake: 1,
				flashColor: 0xffffff,
				sound: "holy",
			}),
			run(() => {
				this.setAlpha(0.5);
				this.#isPhasing = true;
			}),
			// Always become solid again, even if a dash fails.
			sel(
				seq(
					dash(crouchTime + 100),
					...Array.from({ length: count - 1 }, () => dash(crouchTime))
				),
				run(() => undefined)
			),
			run(() => {
				this.setAlpha(1);
				this.#isPhasing = false;
			}),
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

	/**
	 * Like the ambush but without the creeping: the boss blinks in near the
	 * player, charges up, and slashes, three times. It lands just inside its
	 * reach so standing still gets the player hit but stepping away doesn't.
	 */
	#createBlinkAmbush(): Creator {
		const blink = () =>
			seq(
				act(RandomTeleport, {
					postTeleportDelay: 300,
					minDistanceFromPlayer: 55,
					maxDistanceFromPlayer: 80,
				}),
				act(Telegraph, {
					duration: 1100,
					shake: 1,
					charge: spiritColor,
					sound: "ice-charge",
				}),
				act(SlashTowardPlayer, 140),
				wait(600)
			);
		return seq(
			act(Telegraph, { duration: 600, flashColor: this.primaryColor }),
			dark({ glowColor: spiritColor }, blink(), blink(), blink()),
			act(Tired, { duration: 1800, pushable: false, statusIcon: 0 })
		);
	}

	/**
	 * Gather spirit energy and release it in three rings of orbs that spiral
	 * outward, each turned so its gaps fall between the last one's, so the
	 * player has to weave (or spend the spirit card).
	 */
	#createSoulBurst(): Creator {
		const ring = (angleOffset: number) =>
			act(SpiritOrbRing, {
				speed: 65,
				count: 12,
				angleOffset,
				colorTint: spiritColor,
				postAttackTime: 800,
			});
		return seq(
			act(Telegraph, {
				duration: 1000,
				squash: -0.2,
				charge: spiritColor,
				sound: "holy",
			}),
			ring(0),
			ring(15),
			ring(0),
			act(Tired, { duration: 1500, pushable: false })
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

	doesCollideWithTile(
		tile: Phaser.Tilemaps.Tile | Phaser.Types.Physics.Arcade.GameObjectWithBody
	): boolean {
		if (!this.#isPhasing || !(tile instanceof Phaser.Tilemaps.Tile)) {
			return true;
		}
		const bounds = this.#getRoomTileBounds();
		return (
			!bounds ||
			tile.x <= bounds.left ||
			tile.x >= bounds.right ||
			tile.y <= bounds.top ||
			tile.y >= bounds.bottom
		);
	}

	/**
	 * The tiles on the edges of the room (inclusive).
	 */
	#getRoomTileBounds():
		{ left: number; top: number; right: number; bottom: number } | undefined {
		const room = getActiveRoom();
		if (!room?.x || !room.y || !room.width || !room.height) {
			return undefined;
		}
		const map = getMap();
		const left = Math.floor(room.x / map.tileWidth);
		const top = Math.floor(room.y / map.tileHeight);
		return {
			left,
			top,
			right: left + Math.floor(room.width / map.tileWidth) - 1,
			bottom: top + Math.floor(room.height / map.tileHeight) - 1,
		};
	}

	/**
	 * Somewhere a little past the player (in the direction the boss would
	 * dash) where the boss fits without overlapping a wall, so passing through
	 * walls never leaves it stuck in one.
	 */
	#getDashTarget(): { x: number; y: number } {
		const player = getPlayerOrThrow();
		const target = player.body.center;
		if (!this.body) {
			return target;
		}
		const start = this.body.center;
		const distance = Phaser.Math.Distance.BetweenPoints(start, target);
		if (distance < 1) {
			return target;
		}
		const direction = {
			x: (target.x - start.x) / distance,
			y: (target.y - start.y) / distance,
		};
		// From past the player back to where the boss started (which is open).
		for (let along = distance + dashOvershoot; along >= 0; along -= 4) {
			const point = {
				x: start.x + direction.x * along,
				y: start.y + direction.y * along,
			};
			if (this.#canStandAt(point)) {
				return point;
			}
		}
		return target;
	}

	#canStandAt(center: { x: number; y: number }): boolean {
		if (!this.body) {
			return false;
		}
		const map = getMap();
		const bounds = this.#getRoomTileBounds();
		if (!bounds) {
			return false;
		}
		const halfWidth = this.body.width / 2;
		const halfHeight = this.body.height / 2;
		const left = map.worldToTileX(center.x - halfWidth) ?? 0;
		const right = map.worldToTileX(center.x + halfWidth) ?? 0;
		const top = map.worldToTileY(center.y - halfHeight) ?? 0;
		const bottom = map.worldToTileY(center.y + halfHeight) ?? 0;
		for (let x = left; x <= right; x++) {
			for (let y = top; y <= bottom; y++) {
				if (
					x <= bounds.left ||
					x >= bounds.right ||
					y <= bounds.top ||
					y >= bounds.bottom
				) {
					return false;
				}
				const background = map.getTileAt(x, y, true, "Background");
				const stuff = map.getTileAt(x, y, false, "Stuff");
				if (
					!background ||
					(isTileWithPropertiesObject(background) &&
						(background.properties.collides || background.properties.isLava)) ||
					stuff?.collides
				) {
					return false;
				}
			}
		}
		return true;
	}
}
