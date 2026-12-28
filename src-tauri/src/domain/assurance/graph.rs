use super::{Graph, Kind, Relation, Result};
use std::collections::{HashMap, HashSet};

pub(super) fn validate_edges(graph: &Graph) -> Result<()> {
    let nodes: HashMap<_, _> = graph.nodes.iter().map(|node| (node.id.as_str(), node)).collect();
    let root = nodes.get(graph.root_id.as_str()).ok_or("Choose a main goal in this assurance case")?;
    if root.kind != Kind::Goal {
        return Err("The main assurance claim must be a Goal".into());
    }
    let mut unique = HashSet::new();
    let mut adjacency: HashMap<&str, Vec<&str>> = HashMap::new();
    let mut incoming = HashSet::new();
    for edge in &graph.edges {
        let from = nodes.get(edge.from.as_str()).ok_or("A relationship starts at a missing element")?;
        let to = nodes.get(edge.to.as_str()).ok_or("A relationship points to a missing element")?;
        if edge.from == edge.to || !unique.insert((&edge.from, &edge.to, edge.kind)) {
            return Err("Relationships must connect distinct elements only once".into());
        }
        let allowed = match edge.kind {
            Relation::SupportedBy => matches!(
                (from.kind, to.kind),
                (Kind::Goal, Kind::Goal | Kind::Strategy | Kind::Solution)
                    | (Kind::Strategy, Kind::Goal)
            ),
            Relation::InContextOf => matches!(
                (from.kind, to.kind),
                (Kind::Goal | Kind::Strategy, Kind::Context | Kind::Assumption | Kind::Justification)
            ),
        };
        if !allowed {
            return Err("This relationship is not permitted for the selected GSN element types".into());
        }
        if edge.kind == Relation::SupportedBy {
            if edge.to == graph.root_id {
                return Err("The main Goal cannot be supported by a higher-level element".into());
            }
            adjacency.entry(&edge.from).or_default().push(&edge.to);
            incoming.insert(edge.to.as_str());
        }
    }
    let mut marks = HashMap::<&str, u8>::new();
    fn visit<'a>(
        node: &'a str,
        adjacency: &HashMap<&'a str, Vec<&'a str>>,
        marks: &mut HashMap<&'a str, u8>,
    ) -> bool {
        match marks.get(node).copied() {
            Some(1) => return false,
            Some(2) => return true,
            _ => {}
        }
        marks.insert(node, 1);
        if adjacency.get(node).is_some_and(|next| next.iter().any(|child| !visit(child, adjacency, marks))) {
            return false;
        }
        marks.insert(node, 2);
        true
    }
    for id in nodes.keys() {
        if !visit(id, &adjacency, &mut marks) {
            return Err("SupportedBy relationships cannot form a cycle".into());
        }
    }
    // Unconnected elements are allowed while drafting. The evaluator surfaces
    // them as gaps so a diagram never gains support from layout alone.
    let _ = incoming;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::Edge;
    use serde_json::from_value;

    fn graph(edges: Vec<Edge>) -> Graph {
        from_value(serde_json::json!({
            "title":"Case", "rootId":"G1", "nodes":[
                {"id":"G1","kind":"Goal","title":"Root"},
                {"id":"G2","kind":"Goal","title":"Child"},
                {"id":"S1","kind":"Strategy","title":"Strategy"},
                {"id":"Sn1","kind":"Solution","title":"Evidence"},
                {"id":"C1","kind":"Context","title":"Context"}
            ], "edges":edges
        })).unwrap()
    }

    #[test]
    fn rejects_unsupported_relationship_and_cycles() {
        assert!(validate_edges(&graph(vec![Edge { from:"G1".into(), to:"C1".into(), kind:Relation::SupportedBy }])).is_err());
        assert!(validate_edges(&graph(vec![
            Edge { from:"G1".into(), to:"G2".into(), kind:Relation::SupportedBy },
            Edge { from:"G2".into(), to:"G1".into(), kind:Relation::SupportedBy },
        ])).is_err());
    }

    #[test]
    fn accepts_gsn_supported_by_and_context_edges() {
        assert!(validate_edges(&graph(vec![
            Edge { from:"G1".into(), to:"S1".into(), kind:Relation::SupportedBy },
            Edge { from:"S1".into(), to:"G2".into(), kind:Relation::SupportedBy },
            Edge { from:"G1".into(), to:"C1".into(), kind:Relation::InContextOf },
        ])).is_ok());
    }
}
