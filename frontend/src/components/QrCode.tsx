import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

type Props = {
  text: string
  size?: number // on screen, in pixels
}

// Always dark on white, whatever the theme: phone cameras read that best.
export default function QrCode({ text, size = 220 }: Props) {
  const [src, setSrc] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(text, {
      margin: 1,
      width: size * 2, // sharp on high-resolution screens and projectors
      errorCorrectionLevel: 'M',
      color: { dark: '#111111', light: '#ffffff' },
    })
      .then((url) => !cancelled && setSrc(url))
      .catch(() => {}) // no QR code: the link and code are still on screen
    return () => {
      cancelled = true
    }
  }, [text, size])

  return (
    <div className="qr" style={{ width: size, height: size }}>
      {src && <img src={src} width={size} height={size} alt={`QR code for ${text}`} />}
    </div>
  )
}