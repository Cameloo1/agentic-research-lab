def domain_permission_summary(domain_pack):
    permissions = domain_pack["default_permissions"]
    return {
        "domain": domain_pack["domain"],
        "network": permissions["network"]["mode"],
        "allowed_commands": permissions["commands"]["allow"],
        "forbidden_actions": domain_pack["forbidden_actions"],
    }

