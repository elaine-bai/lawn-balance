import rawPlants from "@/data/plants.json";

export interface PlantSpecies {
  id: string;
  commonName: string;
  scientificName: string;
  usdaSymbol: string;
  hydrozone: string;
  kl: number;
  seasonType: "cool" | "warm";
  activeMonths: number[];
  minSoilTempF: number;
}

const PLANTS = rawPlants as PlantSpecies[];

export function listPlantSpecies(): PlantSpecies[] {
  return PLANTS;
}

export function getPlantSpecies(id: string): PlantSpecies {
  return PLANTS.find((p) => p.id === id) ?? PLANTS[0];
}
