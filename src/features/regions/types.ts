export interface ProvinceItem  { id: string; name: string }
export interface RegencyItem { id: string; provinceId: string; name: string }
export interface DistrictItem { id: string; regencyId: string; name: string }
export interface VillageItem { id: string; districtId: string; name: string }

export type RegionResponse<T> = { data: T[] } | { error: string }

export interface RegionValue {
  provinceId:  string | null;
  regencyId: string | null;
  districtId: string | null;
  villageId: string | null;
}
