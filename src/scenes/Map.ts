import { Scene } from "phaser";
import {
	getButtonNames,
	getRooms,
	getRoomsVisited,
	getRegionColor,
	getRegionFromRoomName,
	getDataFromRegistry,
} from "../lib/shared";
import { config } from "../lib/config";
import { getMap, getPlayerOrThrow } from "../lib/components";

const topPadding = 35;
const itemSize = 17;
const titleHeight = 24;

export class GameMap extends Scene {
	constructor() {
		super("GameMap");
	}

	create() {
		this.add
			.nineslice(
				this.cameras.main.x,
				this.cameras.main.y + topPadding,
				"panel4",
				0,
				this.cameras.main.width,
				this.cameras.main.height - topPadding,
				8,
				8,
				8,
				8
			)
			.setOrigin(0)
			.setAlpha(0.9);

		this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				this.cameras.main.y + topPadding + 8,
				"RetroGamingWhiteSmall",
				"Map",
				12
			)
			.setDepth(config.mapDepth)
			.setOrigin(0);

		this.createMap();

		// Anchored at the bottom so that wrapped text grows upward.
		this.add
			.bitmapText(
				this.cameras.main.x + itemSize / 2,
				this.cameras.main.y + this.cameras.main.height - 8,
				"RetroGamingWhiteSmall",
				`Press ${getButtonNames(this).map} to resume | ${getButtonNames(this).auras} for Aura Cards`,
				12
			)
			.setDepth(config.mapDepth)
			.setMaxWidth(this.cameras.main.width - itemSize)
			.setOrigin(0, 1);
	}

	drawVisitedRooms(mapScale: number, mapOffset: { x: number; y: number }) {
		const map = getMap();
		const allRooms = getRooms(map);
		const visitedRooms = getRoomsVisited(this.registry);
		const roomBorderColor = 0xffffff;
		allRooms.forEach((room) => {
			const regionName = getRegionFromRoomName(room.name);
			const roomBackgroundColor = getRegionColor(regionName);
			if (!room.x || !room.y || !room.width || !room.height) {
				return;
			}
			if (!visitedRooms.includes(room.name)) {
				return;
			}
			this.add
				.rectangle(
					room.x * mapScale + mapOffset.x,
					room.y * mapScale + mapOffset.y,
					room.width * mapScale,
					room.height * mapScale,
					roomBackgroundColor
				)
				.setDepth(config.mapDepth)
				.setOrigin(0)
				.setStrokeStyle(1, roomBorderColor);
		});
	}

	// Centers the full map horizontally and places it below the title.
	getMapOffset(mapScale: number): { x: number; y: number } {
		const rooms = getRooms(getMap());
		const minX = Math.min(...rooms.map((room) => room.x ?? 0));
		const maxX = Math.max(
			...rooms.map((room) => (room.x ?? 0) + (room.width ?? 0))
		);
		const minY = Math.min(...rooms.map((room) => room.y ?? 0));
		const mapWidth = (maxX - minX) * mapScale;
		return {
			x:
				this.cameras.main.x +
				(this.cameras.main.width - mapWidth) / 2 -
				minX * mapScale,
			y: this.cameras.main.y + topPadding + titleHeight - minY * mapScale,
		};
	}

	drawPlayerOnMap(mapScale: number, mapOffset: { x: number; y: number }): void {
		const player = getPlayerOrThrow();
		const playerActiveRoom = getDataFromRegistry(
			this.registry,
			"playerActiveRoom"
		);

		if (!playerActiveRoom) {
			return;
		}

		const playerPositionOnMap = this.mapGamePointToMapPoint(
			player.x,
			player.y,
			mapScale,
			mapOffset
		);
		const playerMarker = this.add
			.sprite(playerPositionOnMap.x, playerPositionOnMap.y, "icons2", 5)
			.setOrigin(0.5)
			.setScale(0.8)
			.setDepth(config.mapPlayerIconDepth);

		this.tweens.add({
			targets: playerMarker,
			alpha: 0,
			ease: "Cubic.easeOut",
			duration: 800,
			repeatDelay: 400,
			repeat: -1,
			yoyo: true,
		});
	}

	createMap() {
		const mapScale = 0.04;
		const mapOffset = this.getMapOffset(mapScale);
		this.drawVisitedRooms(mapScale, mapOffset);
		this.drawPlayerOnMap(mapScale, mapOffset);
	}

	mapGamePointToMapPoint(
		x: number,
		y: number,
		mapScale: number,
		mapOffset: { x: number; y: number }
	): { x: number; y: number } {
		return {
			x: x * mapScale + mapOffset.x,
			y: y * mapScale + mapOffset.y,
		};
	}

	update() {}
}
