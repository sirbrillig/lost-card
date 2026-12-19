import {
	DataKeys,
	getTilesInRoom,
	isTileWithPropertiesObject,
} from "../lib/shared";
import { EnemyManager } from "../lib/EnemyManager";
import {
	WaitForActive,
	Roar,
	LeftRightMarch,
	IceBeam,
	PowerUp,
	FireWall,
	LaserSight,
	Telegraph,
	Tired,
	Burrow,
	ShakeCamera,
	Shockwave,
	RockBallRing,
	FreezeWater,
} from "../lib/behaviors";
import {
	type Creator,
	act,
	check,
	cycle,
	loop,
	once,
	parallel,
	random,
	sel,
	seq,
	tree,
	wait,
} from "../lib/behaviorTree";
import { getActiveRoom, getMap, getPlayerOrThrow } from "../lib/components";
import { BaseMonster } from "./BaseMonster";

// Phase two attacks are picked by how far away the player is (center to
// center). A player who walks out on the ice to fight up close gets a frost
// nova; one who stays on the shore gets attacks that reach them there.
const closeRange = 64;

const iceColor = 0xa8e8ff;
const waveColor = 0x0800ff;

export class IceBoss extends BaseMonster {
	hitPoints: number = 110;
	primaryColor: number = 0x39b7e0;
	isBoss = true;

	constructor(
		scene: Phaser.Scene,
		enemyManager: EnemyManager,
		x: number,
		y: number
	) {
		super(scene, enemyManager, x, y, "bosses1", 6);

		if (!this.body) {
			throw new Error("Could not create monster");
		}

		this.setSize(this.width * 0.6, this.height * 0.65);
		this.setOffset(this.body.offset.x, this.body.offset.y + 10);
		this.setOrigin(0.5, 0.75);
		this.data.set(DataKeys.Freezable, false);
		this.data.set(DataKeys.Pushable, false);
	}

	getInitialState() {
		return "main";
	}

	initSprites() {
		this.anims.create({
			key: "roar",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 6,
				end: 8,
			}),
			frameRate: 10,
			repeat: 8,
		});

		this.anims.create({
			key: "left",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 18,
				end: 20,
			}),
			frameRate: 10,
			repeat: -1,
		});
		this.anims.create({
			key: "right",
			frames: this.anims.generateFrameNumbers("bosses1", {
				start: 30,
				end: 32,
			}),
			frameRate: 10,
			repeat: -1,
		});
	}

	doesCollideWithTile(
		tile: Phaser.Tilemaps.Tile | Phaser.Types.Physics.Arcade.GameObjectWithBody
	): boolean {
		if (!isTileWithPropertiesObject(tile)) {
			return true;
		}
		if (tile.properties.isWater) {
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

	#createPhaseOneCycle(): Creator {
		return seq(
			act(LeftRightMarch, { speed: 70 }),
			this.#createPhaseOneAttacks()
		);
	}

	/**
	 * At half health the boss roars and dives under the water, surfacing next to
	 * the player. The rumble gives them time to get clear.
	 */
	#createEnrage(): Creator {
		return seq(
			act(Roar),
			// The roar stuns the player so give them a moment to get moving.
			wait(400),
			this.#createDive()
		);
	}

	/**
	 * Phase two has short marches and attacks picked at random (never the same
	 * one twice in a row) based on where the player is.
	 */
	#createPhaseTwoCycle(): Creator {
		return seq(
			act(LeftRightMarch, { speed: 80, minWalkTime: 600, maxWalkTime: 1200 }),
			sel(
				seq(
					check(() => this.#isPlayerClose()),
					this.#createFrostNova()
				),
				random(
					{ avoidRepeatKey: "phase-two-far-attack" },
					this.#createBeamFan(),
					this.#createPincerWaves(),
					this.#createDive()
				)
			)
		);
	}

	#isPlayerClose(): boolean {
		if (!this.body) {
			return false;
		}
		const player = getPlayerOrThrow();
		return (
			Phaser.Math.Distance.BetweenPoints(
				this.body.center,
				player.body.center
			) <= closeRange
		);
	}

	/**
	 * Attacks happen in a fixed order so the player can learn them.
	 */
	#createPhaseOneAttacks(): Creator {
		return cycle(
			this.#createIceBeam(),
			this.#createIceBeam(),
			this.#createWaves()
		);
	}

	/**
	 * Charge up, aim, and fire a beam at the player that freezes the water it
	 * crosses, leaving a path the player can use to reach the boss. The aim line
	 * shows where that path will be, and the boss tires afterward so there is
	 * time to use it.
	 */
	#createIceBeam(): Creator {
		return this.#createBeams([0]);
	}

	/**
	 * Three beams in a spread: harder to dodge, but they leave three paths.
	 */
	#createBeamFan(): Creator {
		return this.#createBeams([-25, 0, 25]);
	}

	/**
	 * Fire a beam at each angle (in degrees away from the player), each where
	 * its own aim line pointed.
	 */
	#createBeams(angleOffsets: number[]): Creator {
		const targets: Array<{ x: number; y: number } | undefined> = [];
		return seq(
			act(PowerUp),
			parallel(
				...angleOffsets.map((angleOffset, index) =>
					act(LaserSight, {
						isHidden: false,
						fromCenter: true,
						color: iceColor,
						postAttackTime: 700,
						angleOffset,
						onTarget: (aimedAt) => {
							targets[index] = aimedAt;
						},
					})
				)
			),
			// Fire where the lasers aimed.
			parallel(
				...angleOffsets.map((_, index) =>
					act(IceBeam, 150, { targetPosition: () => targets[index] })
				)
			),
			// Rest so the player can cross the new ice and hit back.
			act(Tired, { duration: 1500, pushable: false })
		);
	}

	/**
	 * The boss rears up and the water rises along one wall, showing where each
	 * wave will start, then four sweeps cross the room. The rows alternate
	 * spacing so the gaps move between sweeps. The boss keeps moving between
	 * sweeps so the waves aren't a free chance to hit it.
	 */
	#createWaves(): Creator {
		const waveTime = 3000;
		const moveBetweenWaves = act(LeftRightMarch, {
			speed: 70,
			minWalkTime: waveTime,
			maxWalkTime: waveTime,
			pace: true,
		});
		return seq(
			this.#createWaveTelegraph(),
			this.#createWave(16, 36, "right", 0),
			moveBetweenWaves,
			this.#createWave(10, 40, "right", 0),
			moveBetweenWaves,
			this.#createWave(16, 36, "right", 0),
			moveBetweenWaves,
			this.#createWave(10, 40)
		);
	}

	/**
	 * Waves from one side, then (while those are still crossing) from the
	 * other. Both use the same rows so their gaps line up: the two sets can
	 * reach the player at the same time, and dodging on ice is too slow to
	 * jump between different gaps.
	 */
	#createPincerWaves(): Creator {
		return seq(
			this.#createWaveTelegraph(),
			parallel(
				this.#createWave(10, 40, "right"),
				seq(wait(1500), this.#createWave(10, 40, "left"))
			)
		);
	}

	#createWaveTelegraph(): Creator {
		return act(Telegraph, {
			duration: 900,
			squash: -0.3,
			shake: 1,
			flashColor: 0xffffff,
			dust: true,
			sound: "wave",
		});
	}

	#createWave(
		count: number,
		fireHeight: number,
		direction: "left" | "right" = "right",
		postAttackTime = 3000
	): Creator {
		return act(FireWall, {
			speed: 7000,
			count,
			direction,
			colorTint: waveColor,
			postAttackTime,
			fireHeight,
			telegraphTime: 800,
		});
	}

	/**
	 * The boss charges up a ring of cold and blasts anyone standing next to it.
	 * Getting away on ice is slow, so the warning is long and outlines exactly
	 * how far the blast reaches.
	 */
	#createFrostNova(): Creator {
		const warnTime = 1200;
		return seq(
			parallel(
				act(Telegraph, {
					duration: warnTime,
					squash: 0.2,
					shake: 1,
					flashColor: 0xffffff,
				}),
				act(Shockwave, {
					radius: 56,
					duration: 350,
					color: iceColor,
					warnTime,
				})
			),
			wait(600)
		);
	}

	/**
	 * Dive under the water and surface as close to the player as the water
	 * allows, blasting out a ring of ice shards. The ripples show where it will
	 * come up. It freezes the water around it as it surfaces, then rests on
	 * that ice so the player can reach it.
	 */
	#createDive(): Creator {
		return seq(
			act(Telegraph, {
				duration: 500,
				shake: 1,
				flashColor: 0xffffff,
				dust: true,
			}),
			act(Burrow, {
				travelTime: 900,
				postAttackTime: 800,
				rumble: true,
				targetPosition: () => this.#getDiveTarget(),
			}),
			act(FreezeWater, { radius: 40 }),
			parallel(
				act(ShakeCamera, { duration: 400 }),
				act(Shockwave, { radius: 45, duration: 250, color: iceColor }),
				act(RockBallRing, {
					count: 10,
					speed: 80,
					ignoreInteriorWalls: true,
					appearance: "ice",
				})
			),
			act(Tired, { duration: 1500, pushable: false })
		);
	}

	/**
	 * Where to put the sprite so the boss surfaces one tile further into the
	 * water than the water tile closest to the player.
	 */
	#getDiveTarget(): { x: number; y: number } | undefined {
		const room = getActiveRoom();
		if (!room || !this.body) {
			return undefined;
		}
		const player = getPlayerOrThrow();
		const waterTiles = getTilesInRoom(getMap(), room, ["Background"]).filter(
			(tile) => isTileWithPropertiesObject(tile) && tile.properties.isWater
		);
		const tileCenter = (tile: Phaser.Tilemaps.Tile) => ({
			x: tile.getCenterX(),
			y: tile.getCenterY(),
		});
		let closest: { x: number; y: number } | undefined;
		let closestDistance = Infinity;
		waterTiles.forEach((tile) => {
			const center = tileCenter(tile);
			const distance = Phaser.Math.Distance.BetweenPoints(
				center,
				player.body.center
			);
			if (distance < closestDistance) {
				closest = center;
				closestDistance = distance;
			}
		});
		if (!closest) {
			return undefined;
		}
		const tileSize = 16;
		const away =
			closestDistance > 0
				? new Phaser.Math.Vector2(
						closest.x - player.body.center.x,
						closest.y - player.body.center.y
					).normalize()
				: new Phaser.Math.Vector2(0, 0);
		const surfaceCenter = {
			x: closest.x + away.x * tileSize,
			y: closest.y + away.y * tileSize,
		};
		// Burrow moves the sprite, whose position is not its body's center.
		return {
			x: surfaceCenter.x - (this.body.center.x - this.x),
			y: surfaceCenter.y - (this.body.center.y - this.y),
		};
	}
}
