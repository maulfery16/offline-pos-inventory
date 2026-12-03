export interface ProvinsiItem  { id: string; name: string }
export interface KabupatenItem { id: string; provinsiId: string; name: string }
export interface KecamatanItem { id: string; kabupatenId: string; name: string }
export interface KelurahanItem { id: string; kecamatanId: string; name: string }

export type WilayahResponse<T> = { data: T[] } | { error: string }

export interface WilayahValue {
  provinsiId:  string | null;
  kabupatenId: string | null;
  kecamatanId: string | null;
  kelurahanId: string | null;
}
