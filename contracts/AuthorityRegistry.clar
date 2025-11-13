;; AuthorityRegistry.clar

(define-constant ERR-UNAUTHORIZED u200)
(define-constant ERR-ALREADY-REGISTERED u201)
(define-constant ERR-NOT-REGISTERED u202)
(define-constant ERR-INVALID-NAME u203)
(define-constant ERR-INVALID-COUNTRY u204)
(define-constant ERR-INVALID-LEVEL u205)
(define-constant ERR-INVALID-URL u206)
(define-constant ERR-MAX-AUTHORITIES u207)
(define-constant ERR-INSUFFICIENT-SIGS u208)
(define-constant ERR-INVALID-SIGNER u209)

(define-data-var next-authority-id uint u0)
(define-data-var max-authorities uint u500)
(define-data-var registration-fee uint u10000000)
(define-data-var required-signatures uint u3)

(define-map authorities
  uint
  {
    name: (string-ascii 100),
    country: (string-ascii 3),
    level: (string-ascii 20),
    website: (string-ascii 200),
    registered-at: uint,
    status: (string-ascii 10),
    issuer: principal
  }
)

(define-map authority-by-issuer
  principal
  uint
)

(define-map authority-by-name
  (string-ascii 100)
  uint
)

(define-map pending-registrations
  uint
  {
    authority-id: uint,
    signatures: (list 10 principal)
  }
)

(define-read-only (get-authority (id uint))
  (map-get? authorities id)
)

(define-read-only (get-authority-by-issuer (issuer principal))
  (map-get? authority-by-issuer issuer)
)

(define-read-only (get-authority-by-name (name (string-ascii 100)))
  (map-get? authority-by-name name)
)

(define-read-only (get-registration-fee)
  (ok (var-get registration-fee))
)

(define-read-only (is-authority-active (id uint))
  (match (map-get? authorities id)
    auth (is-eq (get status auth) "active")
    false
  )
)

(define-private (validate-name (name (string-ascii 100)))
  (if (and (> (len name) u0) (<= (len name) u100))
    (ok true)
    (err ERR-INVALID-NAME)
  )
)

(define-private (validate-country (code (string-ascii 3)))
  (if (and (is-eq (len code) u3) (is-alpha code))
    (ok true)
    (err ERR-INVALID-COUNTRY)
  )
)

(define-private (validate-level (level (string-ascii 20)))
  (let ((valid-levels (list "national" "state" "municipal" "regional")))
    (if (is-some (index-of valid-levels level))
      (ok true)
      (err ERR-INVALID-LEVEL)
    )
  )
)

(define-private (validate-url (url (string-ascii 200)))
  (if (and (> (len url) u0) (<= (len url) u200))
    (ok true)
    (err ERR-INVALID-URL)
  )
)

(define-public (register-authority
  (name (string-ascii 100))
  (country (string-ascii 3))
  (level (string-ascii 20))
  (website (string-ascii 200))
)
  (let (
    (authority-id (var-get next-authority-id))
    (issuer tx-sender)
    (existing-by-issuer (map-get? authority-by-issuer issuer))
    (existing-by-name (map-get? authority-by-name name))
  )
    (asserts! (is-none existing-by-issuer) (err ERR-ALREADY-REGISTERED))
    (asserts! (is-none existing-by-name) (err ERR-ALREADY-REGISTERED))
    (asserts! (< authority-id (var-get max-authorities)) (err ERR-MAX-AUTHORITIES))
    (try! (validate-name name))
    (try! (validate-country country))
    (try! (validate-level level))
    (try! (validate-url website))
    (try! (stx-transfer? (var-get registration-fee) tx-sender (as-contract tx-sender)))
    (map-set authorities authority-id
      {
        name: name,
        country: country,
        level: level,
        website: website,
        registered-at: block-height,
        status: "pending",
        issuer: issuer
      }
    )
    (map-set authority-by-issuer issuer authority-id)
    (map-set authority-by-name name authority-id)
    (map-set pending-registrations authority-id { authority-id: authority-id, signatures: (list tx-sender) })
    (var-set next-authority-id (+ authority-id u1))
    (print { event: "authority-registered", id: authority-id })
    (ok authority-id)
  )
)

(define-public (approve-authority-registration (authority-id uint) (signer principal))
  (let (
    (pending (unwrap! (map-get? pending-registrations authority-id) (err ERR-NOT-REGISTERED)))
    (authority (unwrap! (map-get? authorities authority-id) (err ERR-NOT-REGISTERED)))
    (current-sigs (get signatures pending))
  )
    (asserts! (is-authority-active (default-to u0 (map-get? authority-by-issuer signer))) (err ERR-INVALID-SIGNER))
    (asserts! (not (is-some (index-of current-sigs signer))) (err ERR-ALREADY-REGISTERED))
    (let ((new-sigs (unwrap! (as-max-len? (append current-sigs signer) u10) (err ERR-INSUFFICIENT-SIGS))))
      (map-set pending-registrations authority-id
        { authority-id: authority-id, signatures: new-sigs }
      )
      (if (>= (len new-sigs) (var-get required-signatures))
        (begin
          (map-set authorities authority-id (merge authority { status: "active" }))
          (map-delete pending-registrations authority-id)
          (print { event: "authority-approved", id: authority-id })
          (ok true)
        )
        (ok false)
      )
    )
  )
)

(define-public (suspend-authority (authority-id uint))
  (let ((authority (unwrap! (map-get? authorities authority-id) (err ERR-NOT-REGISTERED))))
    (asserts! (is-authority-active (default-to u0 (map-get? authority-by-issuer tx-sender))) (err ERR-UNAUTHORIZED))
    (asserts! (is-eq (get status authority) "active") (err ERR-NOT-REGISTERED))
    (map-set authorities authority-id (merge authority { status: "suspended" }))
    (print { event: "authority-suspended", id: authority-id })
    (ok true)
  )
)

(define-public (update-authority-metadata
  (authority-id uint)
  (new-name (string-ascii 100))
  (new-website (string-ascii 200))
)
  (let ((authority (unwrap! (map-get? authorities authority-id) (err ERR-NOT-REGISTERED))))
    (asserts! (is-eq (get issuer authority) tx-sender) (err ERR-UNAUTHORIZED))
    (try! (validate-name new-name))
    (try! (validate-url new-website))
    (let ((existing-name-id (map-get? authority-by-name new-name)))
      (asserts! (or (is-none existing-name-id) (is-eq (unwrap-panic existing-name-id) authority-id)) (err ERR-ALREADY-REGISTERED))
    )
    (map-delete authority-by-name (get name authority))
    (map-set authorities authority-id
      (merge authority
        {
          name: new-name,
          website: new-website
        }
      )
    )
    (map-set authority-by-name new-name authority-id)
    (print { event: "authority-updated", id: authority-id })
    (ok true)
  )
)

(define-public (set-registration-fee (new-fee uint))
  (begin
    (asserts! (is-authority-active (default-to u0 (map-get? authority-by-issuer tx-sender))) (err ERR-UNAUTHORIZED))
    (var-set registration-fee new-fee)
    (ok true)
  )
)

(define-public (set-required-signatures (new-count uint))
  (begin
    (asserts! (is-authority-active (default-to u0 (map-get? authority-by-issuer tx-sender))) (err ERR-UNAUTHORIZED))
    (asserts! (and (> new-count u0) (<= new-count u10)) (err ERR-INSUFFICIENT-SIGS))
    (var-set required-signatures new-count)
    (ok true)
  )
)