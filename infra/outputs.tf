output "vm_public_ip" {
  value = one(module.oci_vm[*].public_ip)
}

output "ssh_command" {
  value = one([for vm in module.oci_vm : "ssh ubuntu@${vm.public_ip}"])
}

output "hostnames" {
  value = flatten(module.dns[*].hostnames)
}

output "backup_bucket" {
  value = one(module.backup[*].bucket_name)
}

output "backup_access_key_id" {
  value = one(module.backup[*].access_key_id)
}

output "backup_secret_access_key" {
  value     = one(module.backup[*].secret_access_key)
  sensitive = true
}
