const users = {
    101: {
        name: "John"
    },
    102: {
        name: "Priya"
    }
};

function getUser(id) {

    const user = users[id];

    return {
        name: user.name
    };
}

module.exports = getUser;