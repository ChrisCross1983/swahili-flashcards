"use client";

import { type ReactNode } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import CompactOverlay from "@/components/CompactOverlay";

type Props = {
    open: boolean;
    imageUrl: string | null | undefined;
    alt: string;
    onClose: () => void;
    children?: ReactNode;
    confirmOpen?: boolean;
};

/** Renders an already-authorized card image without constructing or persisting a URL. */
export default function CardImageLightbox({ open, imageUrl, alt, onClose, children, confirmOpen = false }: Props) {
    if (!open || !imageUrl || typeof document === "undefined") return null;

    return createPortal(
        <CompactOverlay open title="Kartenbild" onClose={onClose} inactive={confirmOpen} maxWidthClassName="max-w-3xl">
            <div className="space-y-3">
                <Image src={imageUrl} alt={alt} width={1280} height={960} unoptimized className="mx-auto block max-h-[calc(100dvh-13rem)] w-auto max-w-full object-contain" />
                {children}
            </div>
        </CompactOverlay>,
        document.body,
    );
}
