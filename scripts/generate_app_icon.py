"""
generate_app_icon.py
Generates the high-resolution master app icon (1024x1024 PNG) for Irodori Studio.
Theme: Midnight Precision Instrument & Rainbow Soundwave Spectrum (Irodori)
"""

from PIL import Image, ImageDraw, ImageFilter

def create_irodori_icon(output_path: str, size: int = 1024):
    # Transparent base
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    
    # 1. Base Squircle Dimensions
    margin = int(size * 0.0625) # 64px at 1024
    sq_size = size - margin * 2 # 896px
    corner_radius = int(sq_size * 0.22) # ~197px
    
    # Create base squircle mask
    mask = Image.new("L", (size, size), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle(
        [margin, margin, size - margin, size - margin],
        radius=corner_radius,
        fill=255
    )
    
    # 2. Gradient Background (Deep Obsidian: #161820 to #08090c)
    bg_gradient = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    bg_draw = ImageDraw.Draw(bg_gradient)
    
    top_color = (22, 25, 33, 255)      # #161921
    bot_color = (8, 9, 12, 255)         # #08090c
    
    for y in range(size):
        ratio = y / size
        r = int(top_color[0] + (bot_color[0] - top_color[0]) * ratio)
        g = int(top_color[1] + (bot_color[1] - top_color[1]) * ratio)
        b = int(top_color[2] + (bot_color[2] - top_color[2]) * ratio)
        bg_draw.line([(0, y), (size, y)], fill=(r, g, b, 255))
        
    # Apply squircle mask to gradient
    squircle_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    squircle_layer.paste(bg_gradient, (0, 0), mask=mask)
    
    # 3. Precision Border (Inner Stroke: #2c3244, 4px)
    border_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    border_draw = ImageDraw.Draw(border_layer)
    border_draw.rounded_rectangle(
        [margin, margin, size - margin, size - margin],
        radius=corner_radius,
        outline=(44, 50, 68, 255),
        width=int(size * 0.005) # ~5px
    )
    
    # Subtle Outer Drop Shadow
    shadow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    shadow_draw = ImageDraw.Draw(shadow)
    shadow_draw.rounded_rectangle(
        [margin + 4, margin + 14, size - margin - 4, size - margin + 14],
        radius=corner_radius,
        fill=(0, 0, 0, 160)
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(20))
    
    # Composite background & shadow
    img = Image.alpha_composite(img, shadow)
    img = Image.alpha_composite(img, squircle_layer)
    img = Image.alpha_composite(img, border_layer)
    
    # 4. Central Soundwave Spectrum (Irodori Theme)
    # 5 Bars: Purple -> Iris Blue -> Signal Teal -> Neon Lime -> Acid Yellow
    bars = [
        {"ratio": 0.34, "top": (192, 132, 252), "bot": (147, 51, 234)},   # Iris Purple (#c084fc -> #9333ea)
        {"ratio": 0.66, "top": (129, 140, 248), "bot": (79, 70, 229)},    # Indigo (#818cf8 -> #4f46e5)
        {"ratio": 0.98, "top": (94, 255, 235),  "bot": (0, 212, 180)},     # Signal Teal (#5effeb -> #00d4b4)
        {"ratio": 0.66, "top": (190, 242, 100), "bot": (132, 204, 22)},   # Lime (#bef264 -> #84cc16)
        {"ratio": 0.34, "top": (250, 248, 120), "bot": (228, 242, 34)},   # Acid Lime (#faf878 -> #e4f222)
    ]
    
    bar_width = int(size * 0.076) # ~78px
    bar_gap = int(size * 0.052)   # ~53px
    total_bars_width = len(bars) * bar_width + (len(bars) - 1) * bar_gap
    start_x = (size - total_bars_width) // 2
    center_y = size // 2
    max_bar_height = int(size * 0.58) # ~593px
    
    # Ambient Glow Layer
    glow_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow_layer)
    
    for i, bar in enumerate(bars):
        bx = start_x + i * (bar_width + bar_gap)
        bh = int(max_bar_height * bar["ratio"])
        by0 = center_y - bh // 2
        by1 = center_y + bh // 2
        r = bar_width // 2
        glow_draw.rounded_rectangle([bx, by0, bx + bar_width, by1], radius=r, fill=bar["top"] + (255,))
        
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(36))
    glow_r, glow_g, glow_b, glow_a = glow_layer.split()
    glow_a = glow_a.point(lambda p: int(p * 0.40))
    glow_layer.putalpha(glow_a)
    img = Image.alpha_composite(img, glow_layer)
    
    # Foreground Render each bar with vertical gradient
    for i, bar in enumerate(bars):
        bx = start_x + i * (bar_width + bar_gap)
        bh = int(max_bar_height * bar["ratio"])
        by0 = center_y - bh // 2
        by1 = center_y + bh // 2
        r = bar_width // 2
        
        # Create single bar mask
        bar_mask = Image.new("L", (bar_width, bh), 0)
        b_draw = ImageDraw.Draw(bar_mask)
        b_draw.rounded_rectangle([0, 0, bar_width, bh], radius=r, fill=255)
        
        # Create vertical gradient image for the bar
        bar_img = Image.new("RGBA", (bar_width, bh), (0, 0, 0, 0))
        bi_draw = ImageDraw.Draw(bar_img)
        for y in range(bh):
            prog = y / bh
            cr = int(bar["top"][0] + (bar["bot"][0] - bar["top"][0]) * prog)
            cg = int(bar["top"][1] + (bar["bot"][1] - bar["top"][1]) * prog)
            cb = int(bar["top"][2] + (bar["bot"][2] - bar["top"][2]) * prog)
            bi_draw.line([(0, y), (bar_width, y)], fill=(cr, cg, cb, 255))
            
        # Paste gradient with mask
        bar_final = Image.new("RGBA", (bar_width, bh), (0, 0, 0, 0))
        bar_final.paste(bar_img, (0, 0), mask=bar_mask)
        
        # Paste onto main image
        img.paste(bar_final, (bx, by0), mask=bar_final)
    
    # Save master icon
    img.save(output_path, "PNG", optimize=True)
    print(f"Refined master icon successfully created: {output_path} ({size}x{size})")
    return img

if __name__ == "__main__":
    create_irodori_icon("app-icon.png", 1024)
