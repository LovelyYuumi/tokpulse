//! Pure geometry helpers for TokPulse floating HUD placement, edge-docking, and resizing.

use crate::hud::DockEdge;

#[derive(Clone, Copy, Debug)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

pub fn clamp_position(work: Bounds, x: f64, y: f64, w: f64, h: f64) -> (i32, i32) {
    let max_x = (work.x + work.width - w).max(work.x);
    let max_y = (work.y + work.height - h).max(work.y);
    let cx = x.clamp(work.x, max_x).round() as i32;
    let cy = y.clamp(work.y, max_y).round() as i32;
    (cx, cy)
}

pub fn default_hud_position(work: Bounds, scale: f64, w: f64, h: f64) -> (i32, i32) {
    let margin = (40.0 * scale).round();
    let x = work.x + work.width - w - margin;
    let y = work.y + margin;
    clamp_position(work, x, y, w, h)
}

pub fn detect_dock_edge(
    work: Bounds,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    threshold: f64,
    auto_dock: bool,
) -> (DockEdge, i32, i32) {
    let (cx, cy) = clamp_position(work, x, y, w, h);
    if !auto_dock {
        return (DockEdge::None, cx, cy);
    }
    let dist_left = (cx as f64 - work.x).abs();
    let dist_right = ((work.x + work.width) - (cx as f64 + w)).abs();
    let dist_top = (cy as f64 - work.y).abs();

    let min_dist = dist_left.min(dist_right).min(dist_top);
    if min_dist > threshold {
        return (DockEdge::None, cx, cy);
    }
    if (min_dist - dist_left).abs() < 0.5 {
        (DockEdge::Left, work.x.round() as i32, cy)
    } else if (min_dist - dist_right).abs() < 0.5 {
        let rx = (work.x + work.width - w).max(work.x).round() as i32;
        (DockEdge::Right, rx, cy)
    } else {
        (DockEdge::Top, cx, work.y.round() as i32)
    }
}

pub fn resize_for_dock(
    work: Bounds,
    dock_edge: DockEdge,
    cur_x: f64,
    cur_y: f64,
    cur_w: f64,
    cur_h: f64,
    new_w: f64,
    new_h: f64,
) -> (i32, i32) {
    let target_x = match dock_edge {
        DockEdge::Left => work.x,
        DockEdge::Right => work.x + work.width - new_w,
        DockEdge::Top | DockEdge::None => {
            // Keep right-aligned if closer to right edge so expanding doesn't clip off-screen.
            let right_edge = cur_x + cur_w;
            let dist_right = (work.x + work.width - right_edge).abs();
            let dist_left = (cur_x - work.x).abs();
            if dist_right < dist_left {
                right_edge - new_w
            } else {
                cur_x
            }
        }
    };

    let target_y = match dock_edge {
        DockEdge::Top => work.y,
        DockEdge::Left | DockEdge::Right | DockEdge::None => {
            let bottom_edge = cur_y + cur_h;
            if cur_y + new_h > work.y + work.height {
                bottom_edge - new_h
            } else {
                cur_y
            }
        }
    };

    clamp_position(work, target_x, target_y, new_w, new_h)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_across_negative_and_hidpi_monitors() {
        for scale in [1.0, 1.25, 1.5, 2.0] {
            for work in [
                Bounds {
                    x: 0.0,
                    y: 0.0,
                    width: 1920.0,
                    height: 1040.0,
                },
                Bounds {
                    x: -2560.0,
                    y: -120.0,
                    width: 2560.0,
                    height: 1400.0,
                },
            ] {
                let w = 368.0 * scale;
                let h = 88.0 * scale;
                let (dx, dy) = default_hud_position(work, scale, w, h);
                assert!(dx as f64 >= work.x);
                assert!(dy as f64 >= work.y);
                assert!(dx as f64 + w <= work.x + work.width + 1.0);
                assert!(dy as f64 + h <= work.y + work.height + 1.0);
            }
        }
    }

    #[test]
    fn snaps_to_left_right_and_top_edges() {
        let work = Bounds {
            x: 0.0,
            y: 40.0,
            width: 1920.0,
            height: 1000.0,
        };
        let (edge_l, lx, _) = detect_dock_edge(work, 12.0, 300.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_l, DockEdge::Left);
        assert_eq!(lx, 0);

        let (edge_r, rx, _) = detect_dock_edge(work, 1610.0, 300.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_r, DockEdge::Right);
        assert_eq!(rx, 1620);

        let (edge_t, _, ty) = detect_dock_edge(work, 700.0, 52.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_t, DockEdge::Top);
        assert_eq!(ty, 40);

        let (edge_none, _, _) = detect_dock_edge(work, 40.0, 300.0, 300.0, 64.0, 14.0, true);
        assert_eq!(edge_none, DockEdge::None);

        let (edge_disabled, _, _) = detect_dock_edge(work, 0.0, 300.0, 300.0, 64.0, 14.0, false);
        assert_eq!(edge_disabled, DockEdge::None);
    }

    #[test]
    fn resize_keeps_right_docked_capsule_anchored_to_right_edge() {
        let work = Bounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1040.0,
        };
        let (x, y) = resize_for_dock(work, DockEdge::Right, 1896.0, 200.0, 24.0, 88.0, 340.0, 250.0);
        assert_eq!(x, 1920 - 340);
        assert_eq!(y, 200);
    }
}
