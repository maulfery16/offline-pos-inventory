import { ProductForm } from '@/features/products/ProductForm';

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-[18px] font-bold text-[#182230]">Edit Produk</h1>
        <p className="mt-0.5 text-[13px] text-[#5a6675]">Perbarui data produk, satuan, dan harga jual</p>
      </div>
      <ProductForm mode="edit" productId={id} />
    </div>
  );
}
