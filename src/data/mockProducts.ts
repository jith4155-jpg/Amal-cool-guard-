export type ProductPlacement = 'grid' | 'banner' | 'deals' | 'spotlight';

export interface ProductColorVariant {
  id: string;
  colorName: string;
  swatchHex?: string;
  imageUrl: string;
  price: number;
  discountPrice: number;
}

export interface Product {
  id: string;
  name: string;
  price: number;
  discountPrice: number;
  description: string;
  imageUrl: string;
  category: string;
  tag?: string;
  placement?: ProductPlacement;
  drop1?: boolean;
  drop2?: boolean;
  drop3?: boolean;
  enableCOD?: boolean;
  enableUPI?: boolean;
  enableCard?: boolean;
  sectionLabel?: string;
  visible?: boolean;
  isLive?: boolean;
  isDemo?: boolean;
  rating?: number;
  reviewsCount?: number;
  features?: string[];
  stock?: number;
  galleryImages?: string[];
  gstPercent?: number;
  deliveryCharge?: number;
  estimatedDeliveryDays?: string;
  colorVariants?: ProductColorVariant[];
  availableSizes?: string[];
  fabricMaterial?: string;
  apparelBrand?: string;
  apparelFit?: string;
  uploaderId?: string;
  uploaderName?: string;
}

export interface ProductReview {
  id: string;
  productId: string;
  productName?: string;
  userId?: string;
  userEmail?: string;
  userName?: string;
  location?: string;
  rating: number; // 1 to 5
  comment: string;
  status?: string;
  createdAt: string;
  updatedAt?: string;
}

export const MOCK_PRODUCTS: Product[] = [];
