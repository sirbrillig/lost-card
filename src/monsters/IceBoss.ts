import { DataKeys, isTileWithPropertiesObject } from "../lib/shared";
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

export class IceBoss extends BaseMonster {
	hitPoints: number = 80;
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
				act(LeftRightMarch, { speed: 70 }),
				this.#createAttacks()
			)
		);
	}

	/**
	 * Attacks happen in a fixed order so the player can learn them.
	 */
	#createAttacks(): Creator {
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
		let target: { x: number; y: number } | undefined;
		return seq(
			act(PowerUp),
			act(LaserSight, {
				isHidden: false,
				fromCenter: true,
				color: 0xa8e8ff,
				postAttackTime: 700,
				onTarget: (aimedAt) => {
					target = aimedAt;
				},
			}),
			// Fire where the laser aimed.
			act(IceBeam, 150, { targetPosition: () => target }),
			// Rest so the player can cross the new ice and hit back.
			act(Tired, { duration: 1500, pushable: false })
		);
	}

	/**
	 * The boss rears up and the water rises along one wall, showing where each
	 * wave will start, then four sweeps cross the room. The rows alternate
	 * spacing so the gaps move between sweeps.
	 */
	#createWaves(): Creator {
		const waveColor = 0x0800ff;
		const wave = (count: number, fireHeight: number) =>
			act(FireWall, {
				speed: 7000,
				count,
				colorTint: waveColor,
				postAttackTime: 3000,
				fireHeight,
				telegraphTime: 800,
			});
		return seq(
			act(Telegraph, {
				duration: 900,
				squash: -0.3,
				shake: 1,
				flashColor: 0xffffff,
				dust: true,
				sound: "wave",
			}),
			wave(16, 36),
			wave(10, 40),
			wave(16, 36),
			wave(10, 40)
		);
	}
}
