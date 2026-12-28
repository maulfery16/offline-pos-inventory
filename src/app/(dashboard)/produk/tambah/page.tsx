import { ProductForm } from '@/features/products/ProductForm';

export default function TambahProdukPage() {
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-[18px] font-bold text-[#182230]">Tambah Produk</h1>
        <p className="mt-0.5 text-[13px] text-[#5a6675]">Isi data produk baru pada form di bawah</p>
      </div>
      <ProductForm mode="create" />
    </div>
  );
}
